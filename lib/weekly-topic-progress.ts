import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  curriculumTopics,
  dailyQuestionEntries,
  studentTopicWeeklyProgress,
  weeklyStudyPlans,
  type StudyPlanSlot,
  type WeeklyTopicProgressStatus,
} from "@/db/schema";
import { addDaysISO, getCurrentWeekMonday, mondayOfISO, parseMonday } from "@/lib/week-utils";
import type { ExamType } from "@/components/quiz-entry/weekly-quiz-schema";

export interface WeeklyTopicProgressEntry {
  weekStart: string;
  examType: ExamType;
  subjectName: string;
  topicName: string;
  plannedSlots: number;
  completedSlots: number;
  solvedQuestions: number;
  correctCount: number;
  wrongCount: number;
  /** 0-100 aralığında yüzde. */
  accuracyRate: number;
  progressStatus: WeeklyTopicProgressStatus;
  source: "stored" | "derived";
}

interface MutableProgressBucket {
  weekStart: string;
  examType: ExamType;
  subjectName: string;
  topicName: string;
  plannedSlots: number;
  completedSlots: number;
  correct: number;
  wrong: number;
  blank: number;
}

const WEEK_MS = 7 * 86_400_000;

/** Doğru / (doğru + yanlış) oranını 0-100 yüzde olarak döndürür. */
export function computeAccuracyRate(correct: number, wrong: number): number {
  const answered = correct + wrong;
  if (answered <= 0) return 0;
  return Math.round((correct / answered) * 1000) / 10;
}

/** Konunun haftalık gelişim durumunu hesaplar. */
export function deriveWeeklyProgressStatus(input: {
  plannedSlots: number;
  completedSlots: number;
  solvedQuestions: number;
  correctCount: number;
  wrongCount: number;
  /** Hafta geçmişte kaldı mı? Geçmiş haftada yarım kalan iş pekiştirme ister. */
  isPastWeek: boolean;
}): WeeklyTopicProgressStatus {
  const accuracy = computeAccuracyRate(input.correctCount, input.wrongCount);
  const answered = input.correctCount + input.wrongCount;

  if (answered > 0 && accuracy < 60) {
    return "needs_reinforcement";
  }
  if (
    input.plannedSlots > 0 &&
    input.completedSlots < input.plannedSlots
  ) {
    return input.isPastWeek ? "needs_reinforcement" : "in_progress";
  }
  if (
    input.plannedSlots > 0 &&
    input.completedSlots >= input.plannedSlots
  ) {
    return "completed";
  }
  if (input.solvedQuestions >= 40 && accuracy >= 75) {
    return "completed";
  }
  return "in_progress";
}

/** Konu bazlı eşleştirme anahtarı (sınav türü dahil). */
export function weeklyProgressTopicKey(
  examType: string,
  subjectName: string,
  topicName: string,
): string {
  return `${examType}|${weeklySubjectTopicKey(subjectName, topicName)}`;
}

/**
 * Ders + konu anahtarı (sınav türü hariç).
 *
 * TYT ve AYT müfredatında aynı adı taşıyan konular (ör. "Fizik / İş, Güç ve
 * Enerji") bulunur. Tablodaki tekil indeks sınav türünü içermediği için bu
 * kayıtlar tek satırda birleştirilir.
 */
export function weeklySubjectTopicKey(
  subjectName: string,
  topicName: string,
): string {
  const subject = subjectName.trim().toLocaleLowerCase("tr-TR");
  const topic = topicName.trim().toLocaleLowerCase("tr-TR");
  return `${subject}|${topic}`;
}

/** İki hafta başlangıcı arasındaki hafta farkı (referans - kaynak). */
export function weeksBetweenWeekStarts(
  fromWeekStart: string,
  toWeekStart: string,
): number {
  const [fy, fm, fd] = fromWeekStart.split("-").map(Number);
  const [ty, tm, td] = toWeekStart.split("-").map(Number);
  const diff =
    (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / WEEK_MS;
  return Math.max(0, Math.round(diff));
}

function bucketKey(bucket: {
  weekStart: string;
  subjectName: string;
  topicName: string;
}): string {
  return `${bucket.weekStart}|${weeklySubjectTopicKey(
    bucket.subjectName,
    bucket.topicName,
  )}`;
}

function weekStartsBetween(endWeekStart: string, weeks: number): string[] {
  const starts: string[] = [];
  for (let index = weeks - 1; index >= 0; index -= 1) {
    starts.push(addDaysISO(endWeekStart, -7 * index));
  }
  return starts;
}

function asExamType(value: unknown): ExamType {
  return value === "AYT" ? "AYT" : value === "YDT" ? "YDT" : "TYT";
}

/**
 * Aynı hafta + ders + konu için gelen kayıtları tek kovada birleştirir.
 *
 * Sınav türü, daha fazla soru çözülen kayıttan alınır; böylece TYT ve AYT
 * müfredatında aynı adı taşıyan konular tek satırda toplanır ve upsert
 * sırasında "ON CONFLICT ... cannot affect row a second time" hatası oluşmaz.
 */
function mergeBucket(
  buckets: Map<string, MutableProgressBucket>,
  incoming: MutableProgressBucket,
): void {
  const key = bucketKey(incoming);
  const current = buckets.get(key);
  if (!current) {
    buckets.set(key, incoming);
    return;
  }
  current.plannedSlots += incoming.plannedSlots;
  current.completedSlots += incoming.completedSlots;
  current.correct += incoming.correct;
  current.wrong += incoming.wrong;
  current.blank += incoming.blank;
  const incomingSolved =
    incoming.correct + incoming.wrong + incoming.blank;
  const currentSolved = current.correct + current.wrong + current.blank;
  if (incomingSolved > currentSolved) {
    current.examType = incoming.examType;
  }
}

function collectPlanSlots(
  buckets: Map<string, MutableProgressBucket>,
  weekStart: string,
  slots: StudyPlanSlot[] | null | undefined,
): void {
  if (!Array.isArray(slots)) return;
  for (const slot of slots) {
    if (!slot || typeof slot !== "object") continue;
    if (slot.topicId === null || slot.topicId === undefined) continue;
    if (!slot.topicName || !slot.subjectName) continue;
    mergeBucket(buckets, {
      weekStart,
      examType: asExamType(slot.examType),
      subjectName: slot.subjectName,
      topicName: slot.topicName,
      plannedSlots: 1,
      completedSlots: slot.isCompleted === true ? 1 : 0,
      correct: 0,
      wrong: 0,
      blank: 0,
    });
  }
}

/**
 * Verilen haftalardaki günlük soru girişleri ve haftalık plan etütlerinden
 * konu gelişimini türetir. Tablo boşken geriye dönük fallback olarak da
 * kullanılır.
 */
export async function deriveWeeklyTopicProgressForWeeks(
  studentId: string,
  weekStarts: string[],
): Promise<WeeklyTopicProgressEntry[]> {
  const normalized = [...new Set(weekStarts.map((week) => parseMonday(week)))].sort();
  if (normalized.length === 0) return [];

  const firstWeek = normalized[0];
  const lastWeek = normalized[normalized.length - 1];
  const lastWeekEnd = addDaysISO(lastWeek, 6);
  const weekSet = new Set(normalized);

  const [entryRows, planRows] = await Promise.all([
    db
      .select({
        date: dailyQuestionEntries.date,
        examType: curriculumTopics.examType,
        subjectName: curriculumTopics.subjectName,
        topicName: curriculumTopics.topicName,
        correct: sql<number>`coalesce(sum(${dailyQuestionEntries.correct}), 0)::int`,
        wrong: sql<number>`coalesce(sum(${dailyQuestionEntries.wrong}), 0)::int`,
        blank: sql<number>`coalesce(sum(${dailyQuestionEntries.blank}), 0)::int`,
      })
      .from(dailyQuestionEntries)
      .innerJoin(
        curriculumTopics,
        eq(curriculumTopics.id, dailyQuestionEntries.topicId),
      )
      .where(
        and(
          eq(dailyQuestionEntries.studentId, studentId),
          gte(dailyQuestionEntries.date, firstWeek),
          lte(dailyQuestionEntries.date, lastWeekEnd),
        ),
      )
      .groupBy(
        dailyQuestionEntries.date,
        curriculumTopics.examType,
        curriculumTopics.subjectName,
        curriculumTopics.topicName,
      ),
    db
      .select({
        weekStart: weeklyStudyPlans.weekStartDate,
        slots: weeklyStudyPlans.slots,
      })
      .from(weeklyStudyPlans)
      .where(
        and(
          eq(weeklyStudyPlans.studentId, studentId),
          inArray(weeklyStudyPlans.weekStartDate, normalized),
        ),
      ),
  ]);

  const buckets = new Map<string, MutableProgressBucket>();
  for (const row of entryRows) {
    const weekStart = mondayOfISO(row.date);
    if (!weekSet.has(weekStart)) continue;
    mergeBucket(buckets, {
      weekStart,
      examType: asExamType(row.examType),
      subjectName: row.subjectName,
      topicName: row.topicName,
      plannedSlots: 0,
      completedSlots: 0,
      correct: Number(row.correct) || 0,
      wrong: Number(row.wrong) || 0,
      blank: Number(row.blank) || 0,
    });
  }

  for (const row of planRows) {
    collectPlanSlots(buckets, row.weekStart, row.slots);
  }

  const currentMonday = getCurrentWeekMonday();
  return [...buckets.values()].map((bucket) => {
    const solvedQuestions =
      bucket.correct + bucket.wrong + bucket.blank;
    const accuracyRate = computeAccuracyRate(bucket.correct, bucket.wrong);
    return {
      weekStart: bucket.weekStart,
      examType: bucket.examType,
      subjectName: bucket.subjectName,
      topicName: bucket.topicName,
      plannedSlots: bucket.plannedSlots,
      completedSlots: bucket.completedSlots,
      solvedQuestions,
      correctCount: bucket.correct,
      wrongCount: bucket.wrong,
      accuracyRate,
      progressStatus: deriveWeeklyProgressStatus({
        plannedSlots: bucket.plannedSlots,
        completedSlots: bucket.completedSlots,
        solvedQuestions,
        correctCount: bucket.correct,
        wrongCount: bucket.wrong,
        isPastWeek: bucket.weekStart < currentMonday,
      }),
      source: "derived",
    };
  });
}

export interface WeeklyTopicProgressIndex {
  /** Sınav türü + ders + konu anahtarı. */
  exact: Map<string, WeeklyTopicProgressEntry[]>;
  /** Ders + konu anahtarı (sınav türü hariç). */
  bySubjectTopic: Map<string, WeeklyTopicProgressEntry[]>;
}

/** Konu gelişimi kayıtlarını hızlı arama için indeksler. */
export function indexWeeklyTopicProgress(
  entries: WeeklyTopicProgressEntry[],
): WeeklyTopicProgressIndex {
  const exact = new Map<string, WeeklyTopicProgressEntry[]>();
  const bySubjectTopic = new Map<string, WeeklyTopicProgressEntry[]>();
  for (const entry of entries) {
    const exactKey = weeklyProgressTopicKey(
      entry.examType,
      entry.subjectName,
      entry.topicName,
    );
    const subjectTopicKey = weeklySubjectTopicKey(
      entry.subjectName,
      entry.topicName,
    );
    const exactList = exact.get(exactKey) ?? [];
    exactList.push(entry);
    exact.set(exactKey, exactList);
    const subjectList = bySubjectTopic.get(subjectTopicKey) ?? [];
    subjectList.push(entry);
    bySubjectTopic.set(subjectTopicKey, subjectList);
  }
  return { exact, bySubjectTopic };
}

/**
 * Konu gelişimi geçmişini arar. Sınav türüne özel kayıt yoksa (ör. TYT ve AYT
 * müfredatında aynı adı taşıyan konu tek satırda birleştiyse) ders + konu
 * eşleşmesine düşer.
 */
export function lookupWeeklyTopicProgress(
  index: WeeklyTopicProgressIndex,
  examType: string,
  subjectName: string,
  topicName: string,
): WeeklyTopicProgressEntry[] {
  return (
    index.exact.get(weeklyProgressTopicKey(examType, subjectName, topicName)) ??
    index.bySubjectTopic.get(weeklySubjectTopicKey(subjectName, topicName)) ??
    []
  );
}

/**
 * Tek bir haftanın konu gelişimini hesaplayıp `student_topic_weekly_progress`
 * tablosuna yazar. Mevcut satırlar silinmez; yalnızca güncellenir.
 */
export async function syncWeeklyTopicProgress(input: {
  studentId: string;
  weekStart?: string;
}): Promise<number> {
  const weekStart = parseMonday(input.weekStart);
  const entries = await deriveWeeklyTopicProgressForWeeks(input.studentId, [
    weekStart,
  ]);
  if (entries.length === 0) return 0;

  const now = new Date();
  // Drizzle'ın `$inferInsert` tipi, varsayılan değeri olan NOT NULL
  // kolonları dışarıda bırakır; bu yüzden `set` nesnesi açıkça tiplenir.
  const updateSet = {
    examType: sql`excluded.exam_type`,
    plannedSlots: sql`excluded.planned_slots`,
    completedSlots: sql`excluded.completed_slots`,
    solvedQuestions: sql`excluded.solved_questions`,
    correctCount: sql`excluded.correct_count`,
    wrongCount: sql`excluded.wrong_count`,
    accuracyRate: sql`excluded.accuracy_rate`,
    progressStatus: sql`excluded.progress_status`,
    updatedAt: now,
  } as unknown as PgUpdateSetSource<typeof studentTopicWeeklyProgress>;

  await db
    .insert(studentTopicWeeklyProgress)
    .values(
      entries.map((entry) => ({
        studentId: input.studentId,
        weekStart: entry.weekStart,
        examType: entry.examType,
        subjectName: entry.subjectName,
        topicName: entry.topicName,
        plannedSlots: entry.plannedSlots,
        completedSlots: entry.completedSlots,
        solvedQuestions: entry.solvedQuestions,
        correctCount: entry.correctCount,
        wrongCount: entry.wrongCount,
        accuracyRate: entry.accuracyRate,
        progressStatus: entry.progressStatus,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: [
        studentTopicWeeklyProgress.studentId,
        studentTopicWeeklyProgress.weekStart,
        studentTopicWeeklyProgress.subjectName,
        studentTopicWeeklyProgress.topicName,
      ],
      set: updateSet,
    });

  return entries.length;
}

/**
 * Senkronizasyon hatası ana işlemi bozmasın diye güvenli sarmalayıcı.
 * Hata yalnızca sunucu loguna yazılır.
 */
export async function safeSyncWeeklyTopicProgress(input: {
  studentId: string;
  weekStart?: string;
}): Promise<void> {
  try {
    await syncWeeklyTopicProgress(input);
  } catch (error) {
    console.error("Haftalık konu gelişimi senkronize edilemedi:", error);
  }
}

/** Son N haftanın verisini geriye dönük olarak tabloya işler. */
export async function backfillWeeklyTopicProgress(input: {
  studentId: string;
  referenceWeekStart?: string;
  weeks?: number;
}): Promise<number> {
  const weeks = Math.max(1, input.weeks ?? 4);
  const endWeekStart = parseMonday(input.referenceWeekStart);
  const starts = weekStartsBetween(endWeekStart, weeks);
  let total = 0;
  for (const weekStart of starts) {
    total += await syncWeeklyTopicProgress({
      studentId: input.studentId,
      weekStart,
    });
  }
  return total;
}

/**
 * Son N haftanın konu gelişimini okur. Tabloda veri yoksa veya eksikse
 * günlük girişler ve haftalık planlardan türetilmiş fallback verisi kullanılır.
 */
export async function loadWeeklyTopicProgressHistory(input: {
  studentId: string;
  referenceWeekStart?: string;
  weeks?: number;
}): Promise<WeeklyTopicProgressEntry[]> {
  const weeks = Math.max(1, input.weeks ?? 4);
  const endWeekStart = parseMonday(input.referenceWeekStart);
  const starts = weekStartsBetween(endWeekStart, weeks);
  const firstWeek = starts[0];
  const lastWeek = starts[starts.length - 1];

  const [storedRows, derivedRows] = await Promise.all([
    db
      .select()
      .from(studentTopicWeeklyProgress)
      .where(
        and(
          eq(studentTopicWeeklyProgress.studentId, input.studentId),
          gte(studentTopicWeeklyProgress.weekStart, firstWeek),
          lte(studentTopicWeeklyProgress.weekStart, lastWeek),
        ),
      ),
    deriveWeeklyTopicProgressForWeeks(input.studentId, starts),
  ]);

  const merged = new Map<string, WeeklyTopicProgressEntry>();
  for (const entry of derivedRows) {
    merged.set(bucketKey(entry), entry);
  }
  for (const row of storedRows) {
    const entry: WeeklyTopicProgressEntry = {
      weekStart: row.weekStart,
      examType: asExamType(row.examType),
      subjectName: row.subjectName,
      topicName: row.topicName,
      plannedSlots: row.plannedSlots,
      completedSlots: row.completedSlots,
      solvedQuestions: row.solvedQuestions,
      correctCount: row.correctCount,
      wrongCount: row.wrongCount,
      accuracyRate: row.accuracyRate,
      progressStatus: row.progressStatus,
      source: "stored",
    };
    merged.set(bucketKey(entry), entry);
  }

  return [...merged.values()].sort((a, b) => {
    if (a.weekStart !== b.weekStart) {
      return a.weekStart.localeCompare(b.weekStart);
    }
    const subjectCompare = a.subjectName.localeCompare(b.subjectName, "tr");
    if (subjectCompare !== 0) return subjectCompare;
    return a.topicName.localeCompare(b.topicName, "tr");
  });
}
