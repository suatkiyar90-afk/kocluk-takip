import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  notifications,
  teacherStudents,
  users,
} from "@/db/schema";
import { istanbulDayRange } from "@/lib/week-utils";

/** Öğrenci hareketlerinden üretilen bildirim tipleri. */
export type StudentActivityNotificationType =
  | "daily_entry"
  | "study_plan_progress"
  | "schedule_approved";

export interface StudentActivityContext {
  studentName: string;
  /** Öğrenciye atanmış tüm danışman öğretmenler. */
  advisorIds: string[];
  currentStreak: number;
}

/**
 * Öğrencinin adını, güncel serisini ve danışman öğretmenlerini getirir.
 * Danışman ilişkisi `teacher_students` tablosunda tutulur.
 */
export async function getStudentActivityContext(
  studentId: string,
): Promise<StudentActivityContext | null> {
  try {
    const rows = await db
      .select({
        studentName: users.name,
        currentStreak: users.currentStreak,
        teacherId: teacherStudents.teacherId,
      })
      .from(users)
      .leftJoin(teacherStudents, eq(teacherStudents.studentId, users.id))
      .where(eq(users.id, studentId))
      .orderBy(asc(teacherStudents.createdAt));

    const first = rows[0];
    if (!first) return null;

    const advisorIds: string[] = [];
    for (const row of rows) {
      if (typeof row.teacherId === "string" && !advisorIds.includes(row.teacherId)) {
        advisorIds.push(row.teacherId);
      }
    }

    return {
      studentName: first.studentName.trim() || "Öğrenci",
      currentStreak: first.currentStreak ?? 0,
      advisorIds,
    };
  } catch (err) {
    console.error("Öğrenci bildirim bağlamı okunamadı:", err);
    return null;
  }
}

export interface UpsertStudentActivityNotificationInput {
  studentId: string;
  advisorIds: string[];
  type: StudentActivityNotificationType;
  title: string;
  message: string;
  link: string;
}

/**
 * Aynı öğrenci + tip için bugün oluşturulmuş ve okunmamış bir bildirim varsa
 * yeni satır eklemek yerine onu günceller (spam önleme). Bildirim okunmuşsa
 * veya bugün oluşturulmamışsa yeni bildirim ekler.
 */
export async function upsertStudentActivityNotification(
  input: UpsertStudentActivityNotificationInput,
): Promise<boolean> {
  if (input.advisorIds.length === 0) return false;

  const now = new Date();
  const { start, end } = istanbulDayRange(now);

  try {
    await Promise.all(
      input.advisorIds.map(async (userId) => {
        const existing = await db
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.userId, userId),
              eq(notifications.studentId, input.studentId),
              eq(notifications.type, input.type),
              eq(notifications.isRead, false),
              gte(notifications.createdAt, start),
              lt(notifications.createdAt, end),
            ),
          )
          .orderBy(desc(notifications.createdAt))
          .limit(1);

        const current = existing[0];
        if (current) {
          // Not: proje `strict: false` ile derlendiği için drizzle'ın
          // `$inferInsert` tipi opsiyonel kolonları düşürüyor; bu yüzden
          // createdAt gibi alanları yazarken ham SQL kullanıyoruz.
          await db.execute(sql`
            UPDATE notifications
            SET title = ${input.title},
                message = ${input.message},
                link = ${input.link},
                created_at = ${now},
                updated_at = ${now}
            WHERE id = ${current.id}
          `);
          return;
        }

        await db.execute(sql`
          INSERT INTO notifications (user_id, student_id, type, title, message, link)
          VALUES (
            ${userId},
            ${input.studentId},
            ${input.type},
            ${input.title},
            ${input.message},
            ${input.link}
          )
        `);
      }),
    );
    return true;
  } catch (err) {
    console.error("Bildirim kaydedilemedi:", err);
    return false;
  }
}

export function percentOf(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

export interface DailyEntryNotificationInput {
  studentName: string;
  subjectCount: number;
  total: number;
  correct: number;
  wrong: number;
  streak: number;
  /** Dünün telafi girişi ise "11 Kasım" gibi tarih etiketi. */
  entryDateLabel?: string | null;
}

export function buildDailyEntryNotification(
  input: DailyEntryNotificationInput,
): { title: string; message: string } {
  const accuracy = percentOf(input.correct, input.correct + input.wrong);

  if (input.entryDateLabel) {
    return {
      title: `📝 Dünün Veri Girişi — ${input.studentName}`,
      message: `${input.studentName} dün (${input.entryDateLabel}) için toplam ${input.total} soru girdi. (${input.correct} D / ${input.wrong} Y • %${accuracy} Başarı)`,
    };
  }

  const streakNote =
    input.streak > 1 ? ` 🔥 ${input.streak} günlük seri.` : "";
  return {
    title: `📝 Günlük Veri Girişi — ${input.studentName}`,
    message: `${input.studentName} bugün ${input.subjectCount} dersten toplam ${input.total} soru (${input.correct} D / ${input.wrong} Y • %${accuracy} Başarı) girdi.${streakNote}`,
  };
}

export interface SlotProgressNotificationInput {
  studentName: string;
  slotLabel: string;
  todayCompleted: number;
  todayTotal: number;
  weekCompleted: number;
  weekTotal: number;
}

export function buildSlotProgressNotification(
  input: SlotProgressNotificationInput,
): { title: string; message: string } {
  const weekPct = percentOf(input.weekCompleted, input.weekTotal);

  if (input.todayTotal > 0 && input.todayCompleted >= input.todayTotal) {
    return {
      title: `🎉 Günlük Program Tamamlandı! — ${input.studentName}`,
      message: `${input.studentName} bugünkü tüm etütlerini (${input.todayCompleted}/${input.todayTotal}) eksiksiz tamamladı! (Haftalık uyum: %${weekPct})`,
    };
  }

  return {
    title: `✅ Program İlerlemesi — ${input.studentName}`,
    message: `${input.studentName} "${input.slotLabel}" etüdünü tamamladı. (Bugün: ${input.todayCompleted}/${input.todayTotal} Etüt • Haftalık: ${input.weekCompleted}/${input.weekTotal})`,
  };
}
