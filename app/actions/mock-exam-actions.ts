"use server";

import { z } from "zod";
import { auth } from "@/auth";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { logActivity } from "@/lib/activity-log";
import { mockExams, users } from "@/db/schema";
import type {
  AytGroupNets,
  AytScores,
  AytSubjects,
} from "@/db/schema";
import { sendPushNotification } from "@/lib/web-push-helper";
import { isValidISODate } from "@/lib/week-utils";
import { actionErrorMessage } from "@/lib/action-error";
import { normalizeSearchText } from "@/lib/search-text";
import { chunkRows } from "@/lib/chunk-rows";
import { validateImportedRows } from "@/lib/exam-import/parse-tyt-results";
import type { ImportedExamValues } from "@/lib/exam-import/parse-tyt-results";
import { canStaffAccessStudent } from "@/lib/student-access";

export interface MockExamRecord {
  id: number;
  examName: string;
  examDate: string;
  examType: "TYT" | "AYT" | "YDT";
  turkceNet: number;
  tarihNet: number;
  cografyaNet: number;
  felsefeNet: number;
  dinNet: number;
  matematikNet: number;
  geometriNet: number;
  fizikNet: number;
  kimyaNet: number;
  biyolojiNet: number;
  toplamNet: number;
  tytPuani: number;
  aytScores: AytScores | null;
  aytSubjects: AytSubjects | null;
  aytGroupNets: AytGroupNets | null;
}

export interface ImportedExamRow {
  studentName: string;
  studentNumber: string;
  turkceNet: number;
  tarihNet: number;
  cografyaNet: number;
  felsefeNet: number;
  dinNet: number;
  matematikNet: number;
  geometriNet: number;
  fizikNet: number;
  kimyaNet: number;
  biyolojiNet: number;
  toplamNet: number;
  tytPuani: number;
  aytScores?: AytScores | null;
  aytSubjects?: AytSubjects | null;
  aytGroupNets?: AytGroupNets | null;
}

export type ImportMockExamsResult =
  | {
      success: true;
      data: {
        total: number;
        matched: number;
        unmatched: number;
        unmatchedNumbers: string[];
        saved: ImportedExamRow[];
      };
      message: string;
    }
  | {
      success: false;
      status:
        | "UNAUTHORIZED"
        | "FORBIDDEN"
        | "VALIDATION_FAILED"
        | "DATABASE_ERROR";
      message: string;
    };

type GuardCtx =
  | { ok: true; userId: string }
  | {
      ok: false;
      status: "UNAUTHORIZED" | "FORBIDDEN";
      message: string;
    };

async function getStudentId(): Promise<GuardCtx> {
  const session = await auth();
  if (!session?.user?.id) {
    return {
      ok: false,
      status: "UNAUTHORIZED",
      message: "Oturum açmanız gerekiyor.",
    };
  }
  if (session.user.role !== "student") {
    return {
      ok: false,
      status: "FORBIDDEN",
      message: "Bu işlem için öğrenci yetkisi gerekli.",
    };
  }
  return { ok: true, userId: session.user.id };
}

async function getAdminId(): Promise<GuardCtx> {
  const session = await auth();
  if (!session?.user?.id) {
    return {
      ok: false,
      status: "UNAUTHORIZED",
      message: "Oturum açmanız gerekiyor.",
    };
  }
  if (session.user.role !== "admin") {
    return {
      ok: false,
      status: "FORBIDDEN",
      message: "Bu işlem için yönetici yetkisi gerekli.",
    };
  }
  return { ok: true, userId: session.user.id };
}

async function getTeacherOrAdminId(): Promise<
  | { ok: true; userId: string; role: "teacher" | "admin" }
  | { ok: false; status: "UNAUTHORIZED" | "FORBIDDEN"; message: string }
> {
  const session = await auth();
  if (!session?.user?.id) {
    return {
      ok: false,
      status: "UNAUTHORIZED",
      message: "Oturum açmanız gerekiyor.",
    };
  }
  if (session.user.role !== "teacher" && session.user.role !== "admin") {
    return {
      ok: false,
      status: "FORBIDDEN",
      message: "Bu işlem için öğretmen yetkisi gerekli.",
    };
  }
  return {
    ok: true,
    userId: session.user.id,
    role: session.user.role === "admin" ? "admin" : "teacher",
  };
}

function normalizeNumber(value: string): string {
  return value.trim();
}

function numericKey(value: string): string | null {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return String(parseInt(trimmed, 10));
  }
  return null;
}

/**
 * Excel'den gelen boş hücreler ("", "-", null) opsiyonel sayılır. Aksi halde
 * z.coerce.number() bunları 0'a veya NaN'a çevirip yanıltıcı hata üretir.
 */
function emptyToUndefined(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed === "-" || trimmed === "—") return undefined;
  }
  return value;
}

/**
 * YKS'de 4 yanlış 1 doğruyu götürdüğü için netler negatif olabilir. Net
 * alanlarında alt sınır uygulanmaz; yalnızca taşma koruması için üst sınır
 * vardır. D/Y/N sayıları da Excel'de "Net" kolonu olarak gelebileceğinden
 * negatif kabul edilir; doğrulama sırasında dosya engellenmez.
 */
const netField = z.preprocess(
  emptyToUndefined,
  z.coerce.number().max(1000).optional().nullable(),
);

/** Puan alanları boş/0 gelebilir; alt sınır uygulanmaz. */
const scoreField = z.preprocess(
  emptyToUndefined,
  z.coerce.number().max(1000).optional().nullable(),
);

/** Sıralama alanları boş gelebilir; alt sınır uygulanmaz. */
const rankField = z.preprocess(
  emptyToUndefined,
  z.coerce.number().max(100000000).optional().nullable(),
);

/** Ders D/Y/N sayıları; negatif gelebilir (N kolonu Net olabilir). */
const countField = z.preprocess((value) => {
  const cleaned = emptyToUndefined(value);
  return cleaned === undefined ? 0 : cleaned;
}, z.coerce.number().max(1000));

const aytSubjectCountsSchema = z.object({
  d: countField,
  y: countField,
  n: countField,
  // Bazı dosyalarda ders bazında net kolonu da gelebilir; kabul et, sakla.
  net: netField,
});

const aytSubjectsSchema = z.object({
  edebiyat: aytSubjectCountsSchema.optional(),
  tarih1: aytSubjectCountsSchema.optional(),
  cografya1: aytSubjectCountsSchema.optional(),
  tarih2: aytSubjectCountsSchema.optional(),
  cografya2: aytSubjectCountsSchema.optional(),
  felsefe: aytSubjectCountsSchema.optional(),
  din: aytSubjectCountsSchema.optional(),
  matematik: aytSubjectCountsSchema.optional(),
  geometri: aytSubjectCountsSchema.optional(),
  fizik: aytSubjectCountsSchema.optional(),
  kimya: aytSubjectCountsSchema.optional(),
  biyoloji: aytSubjectCountsSchema.optional(),
});

const aytScoreEntrySchema = z.object({
  score: scoreField,
  genel: rankField,
  kurum: rankField,
  sube: rankField,
  sinif: rankField,
  osym24: rankField,
  osym25: rankField,
  osym26: rankField,
});

const aytScoresSchema = z.object({
  say: aytScoreEntrySchema.optional(),
  ea: aytScoreEntrySchema.optional(),
  soz: aytScoreEntrySchema.optional(),
});

/** Zod hatasını alan yoluyla birlikte, ilk 5 benzersiz satır olarak özetler. */
function formatZodIssues(error: z.ZodError): string {
  const messages: string[] = [];
  const seen = new Set<string>();
  for (const issue of error.issues) {
    const path = issue.path.length > 0 ? issue.path.join(".") : "kök";
    const text = `${path}: ${issue.message}`;
    if (seen.has(text)) continue;
    seen.add(text);
    messages.push(text);
    if (messages.length >= 5) break;
  }
  return messages.join(" | ");
}

const groupNetField = z.preprocess((value) => {
  const cleaned = emptyToUndefined(value);
  return cleaned === undefined ? 0 : cleaned;
}, z.coerce.number().max(1000));

const aytGroupNetsSchema = z.object({
  edebiyatSos1: groupNetField,
  sosyal2: groupNetField,
  matematik: groupNetField,
  fen: groupNetField,
  sayNet: groupNetField,
  eaNet: groupNetField,
  sozNet: groupNetField,
});

const importMockExamsInputSchema = z.object({
  examType: z.enum(["TYT", "AYT"]).default("TYT"),
  examName: z
    .string()
    .trim()
    .min(1, "Deneme adı boş olamaz.")
    .max(200, "Deneme adı çok uzun."),
  examDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Sınav tarihi geçersiz."),
  rows: z
    .array(
      z.object({
        studentNumber: z
          .string()
          .trim()
          .max(50, "Öğrenci numarası çok uzun."),
        studentName: z.string().trim().max(200).optional(),
        turkceNet: netField,
        tarihNet: netField,
        cografyaNet: netField,
        felsefeNet: netField,
        dinNet: netField,
        matematikNet: netField,
        geometriNet: netField,
        fizikNet: netField,
        kimyaNet: netField,
        biyolojiNet: netField,
        toplamNet: netField,
        tytPuani: scoreField,
        aytScores: aytScoresSchema.optional(),
        aytSubjects: aytSubjectsSchema.optional(),
        aytGroupNets: aytGroupNetsSchema.optional(),
      }),
    )
    .max(5000, "Tek dosyada en fazla 5000 satır olabilir."),
});

export async function importMockExams(
  input: unknown,
): Promise<ImportMockExamsResult> {
  const ctx = await getAdminId();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }

  const parsed = importMockExamsInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: formatZodIssues(parsed.error),
    };
  }

  const { examName, examDate, examType, rows } = parsed.data;

  if (!isValidISODate(examDate)) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: "Sınav tarihi gerçek bir tarih olmalı (YYYY-MM-DD).",
    };
  }

  if (examType === "TYT") {
    const rowIssues = validateImportedRows(rows as readonly ImportedExamValues[]);
    if (rowIssues.length > 0) {
      const shown = rowIssues
        .slice(0, 5)
        .map((i) => `Satır ${i.row} (${i.studentNumber}): ${i.message}`);
      const more =
        rowIssues.length > shown.length
          ? ` (+${rowIssues.length - shown.length} hata daha)`
          : "";
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: `Dosyada ${rowIssues.length} satır doğrulama hatası var: ${shown.join(" | ")}${more}. Tüm satırlar düzeltilmeden kaydetme yapılmaz.`,
      };
    }
  }

  try {
    const studentRows = await db
      .select({ id: users.id, name: users.name, studentNumber: users.studentNumber })
      .from(users)
      .where(eq(users.role, "student"));

    const byNormalized = new Map<string, (typeof studentRows)[number]>();
    const byNumeric = new Map<string, (typeof studentRows)[number]>();
    const byName = new Map<string, (typeof studentRows)[number]>();
    for (const s of studentRows) {
      const num = s.studentNumber ?? "";
      const normalized = normalizeNumber(num);
      if (normalized) {
        byNormalized.set(normalized, s);
        const key = numericKey(num);
        if (key !== null) byNumeric.set(key, s);
      }
      const nameKey = normalizeSearchText(s.name ?? "");
      if (nameKey) byName.set(nameKey, s);
    }

    const toInsert: Array<{
      studentId: string;
      studentName: string;
      studentNumber: string;
      turkceNet: number;
      tarihNet: number;
      cografyaNet: number;
      felsefeNet: number;
      dinNet: number;
      matematikNet: number;
      geometriNet: number;
      fizikNet: number;
      kimyaNet: number;
      biyolojiNet: number;
      toplamNet: number;
      tytPuani: number;
      aytScores: AytScores | null;
      aytSubjects: AytSubjects | null;
      aytGroupNets: AytGroupNets | null;
    }> = [];
    const unmatchedNumbers: string[] = [];

    for (const row of rows) {
      const normalized = normalizeNumber(row.studentNumber);
      let student = byNormalized.get(normalized);
      if (!student) {
        const key = numericKey(normalized);
        if (key !== null) student = byNumeric.get(key) ?? undefined;
      }
      if (!student && row.studentName) {
        student = byName.get(normalizeSearchText(row.studentName));
      }
      if (!student) {
        unmatchedNumbers.push(normalized || row.studentName || "—");
        continue;
      }

      toInsert.push({
        studentId: student.id,
        studentName: student.name || "İsimsiz öğrenci",
        studentNumber: student.studentNumber ?? normalized,
        turkceNet: row.turkceNet ?? 0,
        tarihNet: row.tarihNet ?? 0,
        cografyaNet: row.cografyaNet ?? 0,
        felsefeNet: row.felsefeNet ?? 0,
        dinNet: row.dinNet ?? 0,
        matematikNet: row.matematikNet ?? 0,
        geometriNet: row.geometriNet ?? 0,
        fizikNet: row.fizikNet ?? 0,
        kimyaNet: row.kimyaNet ?? 0,
        biyolojiNet: row.biyolojiNet ?? 0,
        toplamNet: row.toplamNet ?? 0,
        tytPuani: row.tytPuani ?? 0,
        aytScores: row.aytScores ?? null,
        aytSubjects: (row.aytSubjects ?? null) as AytSubjects | null,
        aytGroupNets: (row.aytGroupNets ?? null) as AytGroupNets | null,
      });
    }

    let saved: ImportedExamRow[] = [];
    let notifiedStudentIds: string[] = [];
    if (toInsert.length > 0) {
      // Aynı öğrenci birden fazla satırla eşleşirse tek kayda indirgenir;
      // aksi halde ON CONFLICT aynı satırı iki kez güncellemeye çalışır.
      const deduped = new Map<string, (typeof toInsert)[number]>();
      for (const row of toInsert) deduped.set(row.studentId, row);
      const uniqueRows = [...deduped.values()];

      const inserted = await db.transaction(async (tx) => {
        const results: Array<{ studentId: string }> = [];
        for (const chunk of chunkRows(uniqueRows)) {
          const chunkInserted = await tx
            .insert(mockExams)
            .values(
              chunk.map((r) => ({
                studentId: r.studentId,
                examName,
                examDate,
                examType,
                turkceNet: r.turkceNet,
                tarihNet: r.tarihNet,
                cografyaNet: r.cografyaNet,
                felsefeNet: r.felsefeNet,
                dinNet: r.dinNet,
                matematikNet: r.matematikNet,
                geometriNet: r.geometriNet,
                fizikNet: r.fizikNet,
                kimyaNet: r.kimyaNet,
                biyolojiNet: r.biyolojiNet,
                toplamNet: r.toplamNet,
                tytPuani: r.tytPuani,
                aytScores: r.aytScores,
                aytSubjects: r.aytSubjects,
                aytGroupNets: r.aytGroupNets,
              })),
            )
            .onConflictDoUpdate({
              target: [
                mockExams.studentId,
                mockExams.examName,
                mockExams.examDate,
                mockExams.examType,
              ],
              set: {
                turkceNet: sql`excluded.turkce_net`,
                tarihNet: sql`excluded.tarih_net`,
                cografyaNet: sql`excluded.cografya_net`,
                felsefeNet: sql`excluded.felsefe_net`,
                dinNet: sql`excluded.din_net`,
                matematikNet: sql`excluded.matematik_net`,
                geometriNet: sql`excluded.geometri_net`,
                fizikNet: sql`excluded.fizik_net`,
                kimyaNet: sql`excluded.kimya_net`,
                biyolojiNet: sql`excluded.biyoloji_net`,
                toplamNet: sql`excluded.toplam_net`,
                tytPuani: sql`excluded.tyt_puani`,
                aytScores: sql`excluded.ayt_scores`,
                aytSubjects: sql`excluded.ayt_subjects`,
                aytGroupNets: sql`excluded.ayt_group_nets`,
              } as {
                id?: number;
                studentId?: string;
                examName?: string;
                examDate?: string;
                examType?: "TYT" | "AYT" | "YDT";
                turkceNet?: unknown;
                tarihNet?: unknown;
                cografyaNet?: unknown;
                felsefeNet?: unknown;
                dinNet?: unknown;
                matematikNet?: unknown;
                geometriNet?: unknown;
                fizikNet?: unknown;
                kimyaNet?: unknown;
                biyolojiNet?: unknown;
                toplamNet?: unknown;
                tytPuani?: unknown;
                aytScores?: unknown;
                aytSubjects?: unknown;
                aytGroupNets?: unknown;
                createdAt?: Date;
              },
            })
            .returning({ studentId: mockExams.studentId });
          results.push(...chunkInserted);
        }
        return results;
      });

      const savedStudentIds = new Set(inserted.map((i) => i.studentId));
      saved = uniqueRows.filter((r) => savedStudentIds.has(r.studentId));
      notifiedStudentIds = [...savedStudentIds];
    }

    if (notifiedStudentIds.length > 0) {
      await Promise.all(
        notifiedStudentIds.map((studentId) =>
          sendPushNotification(
            studentId,
            "Yeni Deneme Sınavı!",
            "Son deneme sınavının sonuçları sisteme yüklendi. Netlerini ve analizini görmek için tıkla.",
            "/deneme-sinavi",
          ),
        ),
      );
    }

    await logActivity({
      actorId: ctx.userId,
      action: "mock_exam_uploaded",
    });

    return {
      success: true,
      data: {
        total: rows.length,
        matched: saved.length,
        unmatched: unmatchedNumbers.length,
        unmatchedNumbers,
        saved,
      },
      message: `${saved.length} öğrencinin sonucu "${examName}" denemesine kaydedildi.`,
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message:
        actionErrorMessage(err),
    };
  }
}

export type MockExamsResult =
  | {
      success: true;
      data: MockExamRecord[];
      studyField?: "SAY" | "EA" | "SOZ" | "DIL" | null;
    }
  | {
      success: false;
      status: "UNAUTHORIZED" | "FORBIDDEN" | "DATABASE_ERROR";
      message: string;
    };

function toMockExamRecord(r: {
  id: number;
  examName: string;
  examDate: string;
  examType: "TYT" | "AYT" | "YDT";
  turkceNet: number;
  tarihNet: number;
  cografyaNet: number;
  felsefeNet: number;
  dinNet: number;
  matematikNet: number;
  geometriNet: number;
  fizikNet: number;
  kimyaNet: number;
  biyolojiNet: number;
  toplamNet: number;
  tytPuani: number;
  aytScores: AytScores | null;
  aytSubjects: AytSubjects | null;
  aytGroupNets: AytGroupNets | null;
}): MockExamRecord {
  return {
    id: r.id,
    examName: r.examName,
    examDate: r.examDate,
    examType: r.examType,
    turkceNet: r.turkceNet,
    tarihNet: r.tarihNet,
    cografyaNet: r.cografyaNet,
    felsefeNet: r.felsefeNet,
    dinNet: r.dinNet,
    matematikNet: r.matematikNet,
    geometriNet: r.geometriNet,
    fizikNet: r.fizikNet,
    kimyaNet: r.kimyaNet,
    biyolojiNet: r.biyolojiNet,
    toplamNet: r.toplamNet,
    tytPuani: r.tytPuani,
    aytScores: r.aytScores,
    aytSubjects: r.aytSubjects,
    aytGroupNets: r.aytGroupNets,
  };
}

export async function getMyMockExams(): Promise<MockExamsResult> {
  const ctx = await getStudentId();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }

  try {
    const [rows, profileRows] = await Promise.all([
      db
        .select()
        .from(mockExams)
        .where(eq(mockExams.studentId, ctx.userId))
        .orderBy(desc(mockExams.examDate), desc(mockExams.createdAt)),
      db
        .select({ studyField: users.studyField })
        .from(users)
        .where(eq(users.id, ctx.userId))
        .limit(1),
    ]);

    return {
      success: true,
      data: rows.map(toMockExamRecord),
      studyField: profileRows[0]?.studyField ?? null,
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message:
        actionErrorMessage(err),
    };
  }
}

export async function getStudentMockExams(
  studentId: string,
): Promise<MockExamsResult> {
  const ctx = await getTeacherOrAdminId();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }

  try {
    if (
      !(await canStaffAccessStudent(
        { teacherId: ctx.userId, role: ctx.role },
        studentId,
      ))
    ) {
      return {
        success: false,
        status: "FORBIDDEN",
        message: "Bu öğrenci size atanmamış.",
      };
    }

    const [rows, profileRows] = await Promise.all([
      db
        .select()
        .from(mockExams)
        .where(eq(mockExams.studentId, studentId))
        .orderBy(desc(mockExams.examDate), desc(mockExams.createdAt)),
      db
        .select({ studyField: users.studyField })
        .from(users)
        .where(eq(users.id, studentId))
        .limit(1),
    ]);

    return {
      success: true,
      data: rows.map(toMockExamRecord),
      studyField: profileRows[0]?.studyField ?? null,
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message:
        actionErrorMessage(err),
    };
  }
}

export interface PreviewMockExamSummary {
  total: number;
  matched: number;
  unmatched: number;
  unmatchedNumbers: string[];
  existing: number;
  fresh: number;
  nameMismatches: string[];
}

export type PreviewMockExamResult =
  | { success: true; data: PreviewMockExamSummary }
  | {
      success: false;
      status: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_FAILED" | "DATABASE_ERROR";
      message: string;
    };

export async function previewMockExamImport(
  input: unknown,
): Promise<PreviewMockExamResult> {
  const ctx = await getAdminId();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }

  const parsed = importMockExamsInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: formatZodIssues(parsed.error),
    };
  }

  const { examName, examDate, examType, rows } = parsed.data;

  if (!isValidISODate(examDate)) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: "Sınav tarihi gerçek bir tarih olmalı (YYYY-MM-DD).",
    };
  }

  try {
    const studentRows = await db
      .select({
        id: users.id,
        name: users.name,
        studentNumber: users.studentNumber,
      })
      .from(users)
      .where(eq(users.role, "student"));

    const byNormalized = new Map<string, string>();
    const byNumeric = new Map<string, string>();
    const byName = new Map<string, string>();
    for (const s of studentRows) {
      const num = s.studentNumber ?? "";
      const normalized = normalizeNumber(num);
      if (normalized) {
        byNormalized.set(normalized, s.id);
        const key = numericKey(num);
        if (key !== null) byNumeric.set(key, s.id);
      }
      const nameKey = normalizeSearchText(s.name ?? "");
      if (nameKey) byName.set(nameKey, s.id);
    }

    const existingRows = await db
      .select({
        studentId: mockExams.studentId,
        examName: mockExams.examName,
      })
      .from(mockExams)
      .where(
        and(
          eq(mockExams.examDate, examDate),
          eq(mockExams.examType, examType),
        ),
      );
    const existingStudentIds = new Set(existingRows.map((r) => r.studentId));
    const namesOnDate = [...new Set(existingRows.map((r) => r.examName))];
    const nameMismatches = namesOnDate.filter(
      (n) => normalizeSearchText(n) !== normalizeSearchText(examName),
    );

    let matched = 0;
    let unmatched = 0;
    let existing = 0;
    let fresh = 0;
    const unmatchedNumbers: string[] = [];

    for (const row of rows) {
      const normalized = normalizeNumber(row.studentNumber);
      let studentId = byNormalized.get(normalized);
      if (!studentId) {
        const key = numericKey(normalized);
        if (key !== null) studentId = byNumeric.get(key);
      }
      if (!studentId && row.studentName) {
        studentId = byName.get(normalizeSearchText(row.studentName));
      }

      if (!studentId) {
        unmatched += 1;
        unmatchedNumbers.push(normalized || row.studentName || "—");
        continue;
      }

      matched += 1;
      if (existingStudentIds.has(studentId)) existing += 1;
      else fresh += 1;
    }

    return {
      success: true,
      data: {
        total: rows.length,
        matched,
        unmatched,
        unmatchedNumbers,
        existing,
        fresh,
        nameMismatches,
      },
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export interface MockExamGroup {
  examName: string;
  examDate: string;
  examType: "TYT" | "AYT" | "YDT";
  studentCount: number;
  lastUploaded: Date | null;
}

export type MockExamGroupsResult =
  | { success: true; data: MockExamGroup[] }
  | {
      success: false;
      status: "UNAUTHORIZED" | "FORBIDDEN" | "DATABASE_ERROR";
      message: string;
    };

export async function listMockExamGroups(): Promise<MockExamGroupsResult> {
  const ctx = await getAdminId();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }

  try {
    const rows = await db
      .select({
        examName: mockExams.examName,
        examDate: mockExams.examDate,
        examType: mockExams.examType,
        studentCount: sql<number>`count(*)::int`,
        lastUploaded: sql<Date | null>`max(${mockExams.createdAt})`,
      })
      .from(mockExams)
      .groupBy(mockExams.examName, mockExams.examDate, mockExams.examType)
      .orderBy(desc(mockExams.examDate), asc(mockExams.examName));

    return { success: true, data: rows };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export type DeleteMockExamGroupResult =
  | { success: true; deleted: number; message: string }
  | {
      success: false;
      status: "UNAUTHORIZED" | "FORBIDDEN" | "VALIDATION_FAILED" | "DATABASE_ERROR";
      message: string;
    };

const deleteMockExamGroupInputSchema = z.object({
  examName: z.string().trim().min(1).max(200),
  examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Sınav tarihi geçersiz."),
  examType: z.enum(["TYT", "AYT", "YDT"]).optional(),
});

export async function deleteMockExamGroup(
  input: unknown,
): Promise<DeleteMockExamGroupResult> {
  const ctx = await getAdminId();
  if (ctx.ok === false) {
    return { success: false, status: ctx.status, message: ctx.message };
  }

  const parsed = deleteMockExamGroupInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: formatZodIssues(parsed.error),
    };
  }

  const { examName, examDate, examType } = parsed.data;

  try {
    const deleted = await db.transaction(async (tx) => {
      const conditions = [
        eq(mockExams.examName, examName),
        eq(mockExams.examDate, examDate),
      ];
      if (examType) conditions.push(eq(mockExams.examType, examType));
      const rows = await tx
        .delete(mockExams)
        .where(and(...conditions))
        .returning({ id: mockExams.id });
      return rows.length;
    });

    if (deleted > 0) {
      await logActivity({
        actorId: ctx.userId,
        action: "mock_exam_deleted",
      });
    }

    return {
      success: true,
      deleted,
      message: `"${examName}" denemesinin ${deleted} kaydı silindi.`,
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}