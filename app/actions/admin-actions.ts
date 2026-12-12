"use server";

import bcrypt from "bcryptjs";
import { randomInt } from "crypto";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auth } from "@/auth";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  not,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  accounts,
  activityLogs,
  coachingFeedbacks,
  curriculumTopics,
  dailyQuestionEntries,
  gradeSettings,
  mockExams,
  policyAcknowledgments,
  qaThreads,
  questionImages,
  sessions,
  studentDenemeAttempts,
  studentTopicProgress,
  teacherStudents,
  users,
  weeklyQuestionEntries,
} from "@/db/schema";
import {
  STUDY_FIELD_LABELS,
  studyFields,
  type StudyField,
} from "@/components/quiz-entry/weekly-quiz-schema";
import { actionErrorMessage } from "@/lib/action-error";
import { buildEnteredTodaySet } from "@/lib/data-entry-activity";
import { getDenemeLabel } from "@/lib/deneme";
import {
  GRADE_LABELS,
  GRADE_LEVELS,
  normalizeGradeLevel,
  resolveGradeSettings,
  type GradeLevel,
  type GradeSettings,
} from "@/lib/grade-config";
import { getLegalDocument } from "@/lib/legal";
import {
  buildPolicyAcknowledgmentOverview,
  type PolicyAcknowledgmentOverview,
} from "@/lib/policy-overview";
import {
  isUserActiveToday,
  istanbulDayRange,
  todayInIstanbul,
} from "@/lib/week-utils";

export interface AdminTeacher {
  id: string;
  name: string;
  email: string | null;
  policyAcknowledged: boolean;
}

export interface AdminStudent {
  id: string;
  name: string;
  email: string | null;
  studentNumber: string | null;
  policyAcknowledged: boolean;
  studyField: StudyField | null;
  gradeLevel: GradeLevel;
  teacherId: string | null;
  teacherName: string | null;
}

export interface RecentLogin {
  id: string;
  name: string;
  role: "student" | "teacher" | "admin";
  roleLabel: string;
  lastActiveAt: string;
  lastLoginAt: string | null;
}

export interface RecentDataEntry {
  id: number;
  studentName: string;
  examType: string;
  subjectName: string;
  totalSolved: number;
  createdAt: string;
}

const ROLE_LABELS: Record<string, string> = {
  student: "Öğrenci",
  teacher: "Öğretmen",
  admin: "Yönetici",
};

export type AdminActionResult<T> =
  | { success: true; data: T; message: string }
  | {
      success: false;
      status: "UNAUTHORIZED" | "VALIDATION_FAILED" | "CONFLICT" | "DATABASE_ERROR";
      message: string;
    };

const UNAUTHORIZED_MESSAGE = "Oturum açmanız gerekiyor.";
const NOT_ADMIN_MESSAGE = "Bu işlem için yönetici yetkisi gerekli.";

async function getAdminUserId(): Promise<
  | { ok: true; adminId: string }
  | { ok: false; message: string }
> {
  const session = await auth();
  if (!session?.user?.id) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (session.user.role !== "admin") {
    return {
      ok: false,
      message: NOT_ADMIN_MESSAGE,
    };
  }
  return { ok: true, adminId: session.user.id };
}

const USERNAME_PATTERN = /^[a-z0-9._-]+$/;

function addUsernameIssues(
  ctx: z.RefinementCtx,
  username: string,
  path: (string | number)[],
): void {
  if (username.includes("@")) {
    ctx.addIssue({
      code: "custom",
      path,
      message: "Kullanıcı adı '@' içeremez.",
    });
    return;
  }
  if (
    username.length < 3 ||
    username.length > 30 ||
    !USERNAME_PATTERN.test(username)
  ) {
    ctx.addIssue({
      code: "custom",
      path,
      message:
        "Kullanıcı adı 3-30 karakter olmalı; yalnızca a-z, 0-9, nokta, alt çizgi ve tire içerebilir.",
    });
  }
}

const createUserSchema = z
  .object({
    name: z.string().trim().min(1, "Ad boş olamaz.").max(100),
    email: z.string().trim().toLowerCase(),
    password: z.string().min(6, "Şifre en az 6 karakter olmalı.").max(200),
    role: z.enum(["teacher", "student"]),
    studentNumber: z
      .string()
      .trim()
      .optional()
      .nullable()
      .refine(
        (v) =>
          v === undefined ||
          v === null ||
          v === "" ||
          /^[A-Za-z0-9\-/._]{1,50}$/.test(v),
        "Öğrenci numarası geçersiz.",
      ),
    studyField: z.enum(studyFields).optional().nullable(),
    gradeLevel: z.union([z.literal(11), z.literal(12)]).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.role === "teacher") {
      addUsernameIssues(ctx, value.email, ["email"]);
      return;
    }
    const parsedEmail = z
      .string()
      .trim()
      .min(1, "E-posta boş olamaz.")
      .email("Geçerli bir e-posta girin.")
      .safeParse(value.email);
    if (!parsedEmail.success) {
      ctx.addIssue({
        code: "custom",
        path: ["email"],
        message:
          parsedEmail.error.issues[0]?.message ?? "Geçerli bir e-posta girin.",
      });
    }
  });

export async function adminCreateUser(
  input: unknown,
): Promise<AdminActionResult<{ id: string }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }
  const { name, email, password, role, studentNumber, studyField, gradeLevel } =
    parsed.data;
  const normalizedStudentNumber =
    role === "student" && studentNumber ? studentNumber.trim() : null;

  try {
    if (role === "teacher") {
      const existingUsername = await db
        .select({ id: users.id })
        .from(users)
        .where(or(eq(users.email, email), eq(users.studentNumber, email)))
        .limit(1);
      if (existingUsername.length > 0) {
        return {
          success: false,
          status: "CONFLICT",
          message: "Bu kullanıcı adı zaten kullanılıyor.",
        };
      }
    } else {
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (existing.length > 0) {
        return {
          success: false,
          status: "CONFLICT",
          message: "Bu e-posta ile kayıtlı bir kullanıcı zaten var.",
        };
      }
    }

    if (normalizedStudentNumber) {
      const existingNumber = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.studentNumber, normalizedStudentNumber))
        .limit(1);
      if (existingNumber.length > 0) {
        return {
          success: false,
          status: "CONFLICT",
          message: "Bu öğrenci numarası başka bir kullanıcıya ait.",
        };
      }
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const inserted = await db
      .insert(users)
      .values({
        name,
        email,
        role,
        studentNumber: normalizedStudentNumber,
        studyField: role === "student" ? (studyField ?? null) : null,
        gradeLevel: normalizeGradeLevel(gradeLevel),
        passwordHash,
        mustChangePassword: true,
      })
      .returning({ id: users.id });

    const roleLabel = role === "teacher" ? "Öğretmen" : "Öğrenci";
    return {
      success: true,
      data: { id: inserted[0].id },
      message: `${roleLabel} kaydedildi.`,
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

const bulkStudentsSchema = z.object({
  rows: z
    .array(
      z.object({
        fullName: z
          .string()
          .trim()
          .min(1, "Ad soyad boş olamaz.")
          .max(100, "Ad soyad çok uzun."),
        studentNumber: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9\-/._]{1,50}$/, "Öğrenci numarası geçersiz."),
      }),
    )
    .min(1, "En az 1 satır gerekli.")
    .max(1000, "Tek dosyada en fazla 1000 öğrenci olabilir."),
  gradeLevel: z.union([z.literal(11), z.literal(12)]).optional(),
});

export interface BulkCreateSkipped {
  studentNumber: string;
  fullName: string;
  reason: string;
}

export interface BulkCreateData {
  created: number;
  skipped: BulkCreateSkipped[];
}

export async function bulkCreateStudents(
  input: unknown,
): Promise<AdminActionResult<BulkCreateData>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = bulkStudentsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }

  const skipped: BulkCreateSkipped[] = [];
  const bulkGradeLevel = normalizeGradeLevel(parsed.data.gradeLevel);
  const toInsert: Array<{
    name: string;
    email: string;
    role: "student";
    studentNumber: string;
    gradeLevel: GradeLevel;
    passwordHash: string;
    mustChangePassword: true;
  }> = [];

  try {
    const seenNumbers = new Set<string>();
    const numbers = parsed.data.rows.map((r) => r.studentNumber);
    const emails = numbers.map((n) => `${n}@kocluk.local`);

    const [existingNumberRows, existingEmailRows] = await Promise.all([
      db
        .select({ studentNumber: users.studentNumber })
        .from(users)
        .where(inArray(users.studentNumber, numbers)),
      db
        .select({ email: users.email })
        .from(users)
        .where(inArray(users.email, emails)),
    ]);

    const existingNumbers = new Set(
      existingNumberRows
        .map((r) => r.studentNumber)
        .filter((v): v is string => v !== null),
    );
    const existingEmails = new Set(
      existingEmailRows
        .map((r) => r.email)
        .filter((v): v is string => v !== null),
    );

    const passwordHash = await bcrypt.hash("123456", 10);

    for (const row of parsed.data.rows) {
      const number = row.studentNumber;
      if (seenNumbers.has(number)) {
        skipped.push({
          studentNumber: number,
          fullName: row.fullName,
          reason: "Dosyada tekrar eden numara.",
        });
        continue;
      }
      seenNumbers.add(number);

      if (existingNumbers.has(number) || existingEmails.has(`${number}@kocluk.local`)) {
        skipped.push({
          studentNumber: number,
          fullName: row.fullName,
          reason: "Bu numara sistemde zaten kayıtlı.",
        });
        continue;
      }

      toInsert.push({
        name: row.fullName,
        email: `${number}@kocluk.local`,
        role: "student",
        studentNumber: number,
        gradeLevel: bulkGradeLevel,
        passwordHash,
        mustChangePassword: true,
      });
    }

    if (toInsert.length > 0) {
      await db.insert(users).values(toInsert);
    }

    return {
      success: true,
      data: { created: toInsert.length, skipped },
      message: `${toInsert.length} öğrenci eklendi${
        skipped.length > 0 ? `, ${skipped.length} satır atlandı.` : "."
      }`,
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

export async function adminListUsers(): Promise<
  AdminActionResult<{ teachers: AdminTeacher[]; students: AdminStudent[] }>
> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  try {
    const studentDoc = getLegalDocument("kvkk_student");
    const teacherDoc = getLegalDocument("kvkk_teacher");
    const ackStudent = alias(policyAcknowledgments, "list_ack_student");
    const ackTeacher = alias(policyAcknowledgments, "list_ack_teacher");
    const teacherUsers = alias(users, "list_teacher_users");

    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        studentNumber: users.studentNumber,
        studyField: users.studyField,
        gradeLevel: users.gradeLevel,
        studentAckAt: ackStudent.acceptedAt,
        teacherAckAt: ackTeacher.acceptedAt,
        teacherId: teacherUsers.id,
        teacherName: teacherUsers.name,
      })
      .from(users)
      .leftJoin(
        ackStudent,
        and(
          eq(ackStudent.userId, users.id),
          eq(ackStudent.documentKey, studentDoc.key),
          eq(ackStudent.version, studentDoc.version),
        ),
      )
      .leftJoin(
        ackTeacher,
        and(
          eq(ackTeacher.userId, users.id),
          eq(ackTeacher.documentKey, teacherDoc.key),
          eq(ackTeacher.version, teacherDoc.version),
        ),
      )
      .leftJoin(teacherStudents, eq(teacherStudents.studentId, users.id))
      .leftJoin(
        teacherUsers,
        and(
          eq(teacherUsers.id, teacherStudents.teacherId),
          eq(teacherUsers.role, "teacher"),
        ),
      )
      .where(
        or(eq(users.role, "teacher"), eq(users.role, "student")),
      );

    const teachers = rows
      .filter((r) => r.role === "teacher")
      .sort((a, b) => a.name.localeCompare(b.name, "tr"))
      .map((r) => ({
        id: r.id,
        name: r.name,
        email: r.email,
        policyAcknowledged: r.teacherAckAt !== null,
      }));
    const studentsBy = new Map<string, AdminStudent>();
    for (const r of rows) {
      if (r.role !== "student" || studentsBy.has(r.id)) {
        continue;
      }
      studentsBy.set(r.id, {
        id: r.id,
        name: r.name,
        email: r.email,
        studentNumber: r.studentNumber,
        policyAcknowledged: r.studentAckAt !== null,
        studyField: r.studyField ?? null,
        gradeLevel: normalizeGradeLevel(r.gradeLevel),
        teacherId: r.teacherId ?? null,
        teacherName: r.teacherName ?? null,
      });
    }
    const students = [...studentsBy.values()].sort((a, b) =>
      a.name.localeCompare(b.name, "tr"),
    );

    return {
      success: true,
      data: { teachers, students },
      message: "",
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

const updateStudentFieldSchema = z.object({
  studentId: z.string().uuid("Geçerli bir öğrenci seçin."),
  studyField: z.enum(studyFields).nullable(),
});

export async function adminUpdateStudentField(
  input: unknown,
): Promise<AdminActionResult<{ studyField: StudyField | null }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = updateStudentFieldSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }
  const { studentId, studyField } = parsed.data;

  try {
    const student = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, studentId), eq(users.role, "student")))
      .limit(1);
    if (student.length === 0) {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: "Öğrenci bulunamadı.",
      };
    }

    await db
      .update(users)
      .set({ studyField: studyField ?? null })
      .where(eq(users.id, studentId));

    return {
      success: true,
      data: { studyField: studyField ?? null },
      message: studyField
        ? `Alan ${STUDY_FIELD_LABELS[studyField]} olarak güncellendi.`
        : "Alan seçimi kaldırıldı.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

const updateStudentGradeSchema = z.object({
  studentId: z.string().uuid("Geçerli bir öğrenci seçin."),
  gradeLevel: z.union([z.literal(11), z.literal(12)]),
});

export async function adminUpdateStudentGrade(
  input: unknown,
): Promise<AdminActionResult<{ gradeLevel: GradeLevel }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = updateStudentGradeSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }
  const { studentId, gradeLevel } = parsed.data;

  try {
    const student = await db
      .select({ id: users.id, gradeLevel: users.gradeLevel })
      .from(users)
      .where(and(eq(users.id, studentId), eq(users.role, "student")))
      .limit(1);
    if (student.length === 0) {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: "Öğrenci bulunamadı.",
      };
    }

    if (normalizeGradeLevel(student[0].gradeLevel) === gradeLevel) {
      return {
        success: true,
        data: { gradeLevel },
        message: `Öğrenci zaten ${GRADE_LABELS[gradeLevel]} grubunda.`,
      };
    }

    await db
      .update(users)
      .set({ gradeLevel })
      .where(eq(users.id, studentId));

    return {
      success: true,
      data: { gradeLevel },
      message: `Öğrenci ${GRADE_LABELS[gradeLevel]} grubuna taşındı.`,
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export type AdminGradeSettings = Record<GradeLevel, GradeSettings>;

function buildGradeSettingsMap(
  rows: Array<{
    gradeLevel: number;
    entryStartHour: number;
    entryEndHour: number;
    enforceTimeWindow: boolean;
  }>,
): AdminGradeSettings {
  const map = {} as AdminGradeSettings;
  for (const level of GRADE_LEVELS) {
    const row = rows.find((r) => r.gradeLevel === level);
    map[level] = row
      ? resolveGradeSettings(level, {
          entryStartHour: row.entryStartHour,
          entryEndHour: row.entryEndHour,
          enforceTimeWindow: row.enforceTimeWindow,
        })
      : resolveGradeSettings(level, null);
  }
  return map;
}

export async function adminGetGradeSettings(): Promise<
  AdminActionResult<{ settings: AdminGradeSettings }>
> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  try {
    const rows = await db
      .select({
        gradeLevel: gradeSettings.gradeLevel,
        entryStartHour: gradeSettings.entryStartHour,
        entryEndHour: gradeSettings.entryEndHour,
        enforceTimeWindow: gradeSettings.enforceTimeWindow,
      })
      .from(gradeSettings)
      .where(inArray(gradeSettings.gradeLevel, [...GRADE_LEVELS]));

    return {
      success: true,
      data: { settings: buildGradeSettingsMap(rows) },
      message: "",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

const updateGradeSettingsSchema = z
  .object({
    gradeLevel: z.union([z.literal(11), z.literal(12)]),
    entryStartHour: z
      .number()
      .int("Başlangıç saati tam sayı olmalı.")
      .min(0, "Başlangıç saati 0-23 arasında olmalı.")
      .max(23, "Başlangıç saati 0-23 arasında olmalı."),
    entryEndHour: z
      .number()
      .int("Bitiş saati tam sayı olmalı.")
      .min(1, "Bitiş saati 1-24 arasında olmalı.")
      .max(24, "Bitiş saati 1-24 arasında olmalı."),
    enforceTimeWindow: z.boolean(),
  })
  .refine((value) => value.entryStartHour !== value.entryEndHour, {
    path: ["entryEndHour"],
    message: "Başlangıç ve bitiş saati aynı olamaz.",
  });

export async function adminUpdateGradeSettings(
  input: unknown,
): Promise<AdminActionResult<{ settings: GradeSettings }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = updateGradeSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }
  const { gradeLevel, entryStartHour, entryEndHour, enforceTimeWindow } =
    parsed.data;

  try {
    await db.execute(sql`
      INSERT INTO grade_settings (grade_level, entry_start_hour, entry_end_hour, enforce_time_window)
      VALUES (${gradeLevel}, ${entryStartHour}, ${entryEndHour}, ${enforceTimeWindow})
      ON CONFLICT (grade_level) DO UPDATE SET
        entry_start_hour = excluded.entry_start_hour,
        entry_end_hour = excluded.entry_end_hour,
        enforce_time_window = excluded.enforce_time_window,
        updated_at = now()
    `);

    return {
      success: true,
      data: {
        settings: {
          gradeLevel,
          entryStartHour,
          entryEndHour,
          enforceTimeWindow,
        },
      },
      message: `${GRADE_LABELS[gradeLevel]} giriş saatleri güncellendi.`,
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

const assignTeacherSchema = z.object({
  teacherId: z.string().uuid("Geçerli bir öğretmen seçin."),
  studentId: z.string().uuid("Geçerli bir öğrenci seçin."),
});

export async function adminAssignTeacher(
  input: unknown,
): Promise<AdminActionResult<{ assigned: boolean }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = assignTeacherSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }
  const { teacherId, studentId } = parsed.data;

  try {
    const teacherRows = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, teacherId), eq(users.role, "teacher")))
      .limit(1);
    if (teacherRows.length === 0) {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: "Seçilen öğretmen bulunamadı.",
      };
    }

    const studentRows = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, studentId), eq(users.role, "student")))
      .limit(1);
    if (studentRows.length === 0) {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: "Seçilen öğrenci bulunamadı.",
      };
    }

    const existingLink = await db
      .select({ id: teacherStudents.id })
      .from(teacherStudents)
      .where(
        and(
          eq(teacherStudents.teacherId, teacherId),
          eq(teacherStudents.studentId, studentId),
        ),
      )
      .limit(1);

    if (existingLink.length > 0) {
      return {
        success: true,
        data: { assigned: false },
        message: "Bu öğrenci zaten seçilen öğretmene atanmış.",
      };
    }

    await db
      .insert(teacherStudents)
      .values({ teacherId, studentId })
      .onConflictDoNothing();

    return {
      success: true,
      data: { assigned: true },
      message: "Öğrenci öğretmene atandı.",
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

const PASSWORD_UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const PASSWORD_LOWER = "abcdefghijkmnopqrstuvwxyz";
const PASSWORD_DIGITS = "23456789";

function generateTemporaryPassword(): string {
  const pick = (set: string) => set[randomInt(set.length)];
  const chars: string[] = [];
  for (let i = 0; i < 4; i++) chars.push(pick(PASSWORD_UPPER));
  for (let i = 0; i < 4; i++) chars.push(pick(PASSWORD_LOWER));
  for (let i = 0; i < 4; i++) chars.push(pick(PASSWORD_DIGITS));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join("");
}

const resetPasswordSchema = z.object({
  userId: z.string().uuid("Geçerli bir kullanıcı seçin."),
});

export interface AdminResetPasswordData {
  userId: string;
  name: string;
  password: string;
}

export async function adminResetUserPassword(
  input: unknown,
): Promise<AdminActionResult<AdminResetPasswordData>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = resetPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }

  try {
    const rows = await db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(eq(users.id, parsed.data.userId))
      .limit(1);
    const target = rows[0];
    if (!target || (target.role !== "teacher" && target.role !== "student")) {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: "Sıfırlanacak kullanıcı bulunamadı.",
      };
    }

    const password = generateTemporaryPassword();
    const passwordHash = await bcrypt.hash(password, 10);
    await db
      .update(users)
      .set({ passwordHash, mustChangePassword: true })
      .where(eq(users.id, target.id));

    return {
      success: true,
      data: { userId: target.id, name: target.name, password },
      message: `${target.name} için yeni şifre oluşturuldu.`,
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

const updateUsernameSchema = z
  .object({
    userId: z.string().uuid("Geçerli bir kullanıcı seçin."),
    username: z.string().trim().toLowerCase(),
  })
  .superRefine((value, ctx) => {
    addUsernameIssues(ctx, value.username, ["username"]);
  });

export async function adminUpdateTeacherUsername(
  input: unknown,
): Promise<AdminActionResult<{ userId: string; username: string }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = updateUsernameSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }
  const { userId, username } = parsed.data;

  try {
    const targetRows = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const target = targetRows[0];
    if (!target || target.role !== "teacher") {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: "Güncellenecek öğretmen bulunamadı.",
      };
    }

    const clashRows = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          or(eq(users.email, username), eq(users.studentNumber, username)),
          ne(users.id, userId),
        ),
      )
      .limit(1);
    if (clashRows.length > 0) {
      return {
        success: false,
        status: "CONFLICT",
        message: "Bu kullanıcı adı zaten kullanılıyor.",
      };
    }

    await db.update(users).set({ email: username }).where(eq(users.id, userId));

    return {
      success: true,
      data: { userId, username },
      message: "Kullanıcı adı güncellendi.",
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

export async function getRecentLogins(): Promise<
  AdminActionResult<{ logins: RecentLogin[] }>
> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  try {
    const greatestDate = (a: Date | null, b: Date | null): Date | null =>
      a && b ? (a > b ? a : b) : (a ?? b);
    const lastActive = sql<Date | null>`greatest(${users.lastSeenAt}, ${users.lastLoginAt})`;

    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        role: users.role,
        lastLoginAt: users.lastLoginAt,
        lastSeenAt: users.lastSeenAt,
      })
      .from(users)
      .where(isNotNull(lastActive))
      .orderBy(desc(lastActive))
      .limit(20);

    const logins: RecentLogin[] = [];
    for (const row of rows) {
      const lastActiveAt = greatestDate(row.lastSeenAt, row.lastLoginAt);
      if (!lastActiveAt) {
        continue;
      }
      logins.push({
        id: row.id,
        name: row.name || "İsimsiz kullanıcı",
        role: row.role,
        roleLabel: ROLE_LABELS[row.role] ?? row.role,
        lastActiveAt: lastActiveAt.toISOString(),
        lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
      });
    }

    return {
      success: true,
      data: { logins },
      message: "Son görülenler yüklendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export async function getRecentDataEntries(): Promise<
  AdminActionResult<{ entries: RecentDataEntry[] }>
> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  try {
    const [topicRows, denemeRows] = await Promise.all([
      db
        .select({
          id: dailyQuestionEntries.id,
          studentName: users.name,
          examType: dailyQuestionEntries.examType,
          subjectName: curriculumTopics.subjectName,
          totalSolved: sql<number>`${dailyQuestionEntries.correct} + ${dailyQuestionEntries.wrong} + ${dailyQuestionEntries.blank}`,
          createdAt: dailyQuestionEntries.createdAt,
        })
        .from(dailyQuestionEntries)
        .innerJoin(users, eq(dailyQuestionEntries.studentId, users.id))
        .innerJoin(
          curriculumTopics,
          eq(curriculumTopics.id, dailyQuestionEntries.topicId),
        )
        .orderBy(desc(dailyQuestionEntries.createdAt))
        .limit(20),
      db
        .select({
          id: studentDenemeAttempts.id,
          studentName: users.name,
          denemeKey: studentDenemeAttempts.denemeKey,
          totalSolved: sql<number>`${studentDenemeAttempts.correct} + ${studentDenemeAttempts.wrong} + ${studentDenemeAttempts.blank}`,
          createdAt: studentDenemeAttempts.createdAt,
        })
        .from(studentDenemeAttempts)
        .innerJoin(users, eq(studentDenemeAttempts.studentId, users.id))
        .orderBy(desc(studentDenemeAttempts.createdAt))
        .limit(20),
    ]);

    const merged: RecentDataEntry[] = [
      ...topicRows.map((row) => ({
        id: row.id,
        studentName: row.studentName || "İsimsiz öğrenci",
        examType: row.examType,
        subjectName: row.subjectName,
        totalSolved: Number(row.totalSolved),
        createdAt: row.createdAt.toISOString(),
      })),
      ...denemeRows.map((row) => ({
        id: -row.id,
        studentName: row.studentName || "İsimsiz öğrenci",
        examType: "",
        subjectName: getDenemeLabel(row.denemeKey) ?? row.denemeKey,
        totalSolved: Number(row.totalSolved),
        createdAt: row.createdAt.toISOString(),
      })),
    ];
    merged.sort((a, b) =>
      a.createdAt === b.createdAt
        ? b.id - a.id
        : a.createdAt < b.createdAt
          ? 1
          : -1,
    );
    const entries = merged.slice(0, 20);

    return {
      success: true,
      data: { entries },
      message: "Son veri girişleri yüklendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

const ACTIVITY_LABELS: Record<string, string> = {
  feedback_saved: "Dönüt yazdı",
  target_saved: "Hedef belirledi",
  study_plan_saved: "Çalışma programı yayınladı",
  qa_replied: "Soruyu cevapladı",
  mock_exam_uploaded: "Deneme sonucu yükledi",
  mock_exam_deleted: "Deneme sonucu sildi",
  announcement_sent: "Duyuru gönderdi",
  report_viewed: "Öğrenci raporu oluşturdu",
};

export interface RecentTeacherActivity {
  id: number;
  actorId: string;
  actorName: string;
  action: string;
  actionLabel: string;
  studentId: string | null;
  studentName: string | null;
  createdAt: string;
}

export async function getRecentTeacherActivities(): Promise<
  AdminActionResult<{ activities: RecentTeacherActivity[] }>
> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  try {
    const actor = alias(users, "activity_actor");
    const student = alias(users, "activity_student");

    const rows = await db
      .select({
        id: activityLogs.id,
        actorId: activityLogs.actorId,
        action: activityLogs.action,
        studentId: activityLogs.studentId,
        createdAt: activityLogs.createdAt,
        actorName: actor.name,
        studentName: student.name,
      })
      .from(activityLogs)
      .innerJoin(actor, eq(activityLogs.actorId, actor.id))
      .leftJoin(student, eq(activityLogs.studentId, student.id))
      .orderBy(desc(activityLogs.createdAt))
      .limit(30);

    return {
      success: true,
      data: {
        activities: rows.map((row) => ({
          id: row.id,
          actorId: row.actorId,
          actorName: row.actorName || "İsimsiz kullanıcı",
          action: row.action,
          studentId: row.studentId,
          actionLabel: ACTIVITY_LABELS[row.action] ?? row.action,
          studentName: row.studentName,
          createdAt: row.createdAt.toISOString(),
        })),
      },
      message: "Son işlemler yüklendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

const SEED_TEST_EMAILS = ["admin", "teacher", "student"];

export interface InactiveUserRow {
  id: string;
  name: string;
  role: "student" | "teacher";
  studentNumber: string | null;
  lastSeenAt: string | null;
  assignedTeacher: string | null;
}

export interface TodayInactivitySummary {
  studentTotal: number;
  studentOpenedToday: number;
  studentDataEnteredToday: number;
  teacherTotal: number;
  teacherOpenedToday: number;
  teacherActionedToday: number;
}

export interface TodayInactivityData {
  summary: TodayInactivitySummary;
  inactiveStudents: InactiveUserRow[];
  inactiveTeachers: InactiveUserRow[];
  studentsWithoutData: InactiveUserRow[];
  teachersWithoutActivity: InactiveUserRow[];
}

export async function getTodayInactivity(): Promise<
  AdminActionResult<TodayInactivityData>
> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  try {
    const range = istanbulDayRange();

    const [people, dataTodayRows, denemeTodayRows, actorRows, assignmentRows] =
      await Promise.all([
        db
          .select({
            id: users.id,
            name: users.name,
            role: users.role,
            studentNumber: users.studentNumber,
            lastSeenAt: users.lastSeenAt,
            lastLoginAt: users.lastLoginAt,
          })
          .from(users)
          .where(
            and(
              inArray(users.role, ["student", "teacher"]),
              or(
                isNull(users.email),
                not(inArray(users.email, SEED_TEST_EMAILS)),
              ),
            ),
          ),
        db
          .selectDistinct({ studentId: dailyQuestionEntries.studentId })
          .from(dailyQuestionEntries)
          .where(
            and(
              gte(dailyQuestionEntries.createdAt, range.start),
              lt(dailyQuestionEntries.createdAt, range.end),
            ),
          ),
        db
          .selectDistinct({ studentId: studentDenemeAttempts.studentId })
          .from(studentDenemeAttempts)
          .where(
            and(
              gte(studentDenemeAttempts.createdAt, range.start),
              lt(studentDenemeAttempts.createdAt, range.end),
            ),
          ),
        db
          .selectDistinct({ actorId: activityLogs.actorId })
          .from(activityLogs)
          .where(
            and(
              gte(activityLogs.createdAt, range.start),
              lt(activityLogs.createdAt, range.end),
            ),
          ),
        db
          .select({
            studentId: teacherStudents.studentId,
            teacherName: users.name,
          })
          .from(teacherStudents)
          .innerJoin(users, eq(teacherStudents.teacherId, users.id))
          .orderBy(teacherStudents.createdAt),
      ]);

    const teacherByStudent = new Map<string, string>();
    for (const row of assignmentRows) {
      if (!teacherByStudent.has(row.studentId)) {
        teacherByStudent.set(row.studentId, row.teacherName);
      }
    }

    const openedIds = new Set<string>();
    const studentRows: InactiveUserRow[] = [];
    const teacherRows: InactiveUserRow[] = [];

    for (const person of people) {
      const opened = isUserActiveToday(
        person.lastSeenAt,
        person.lastLoginAt,
        range,
      );
      if (opened) {
        openedIds.add(person.id);
      }
      const latest =
        person.lastSeenAt && person.lastLoginAt
          ? person.lastSeenAt.getTime() >= person.lastLoginAt.getTime()
            ? person.lastSeenAt
            : person.lastLoginAt
          : (person.lastSeenAt ?? person.lastLoginAt);
      const row: InactiveUserRow = {
        id: person.id,
        name: person.name || "İsimsiz kullanıcı",
        role: person.role === "teacher" ? "teacher" : "student",
        studentNumber: person.role === "student" ? person.studentNumber : null,
        lastSeenAt: latest ? latest.toISOString() : null,
        assignedTeacher: null,
      };
      if (person.role === "student") {
        row.assignedTeacher = teacherByStudent.get(person.id) ?? null;
        studentRows.push(row);
      } else {
        teacherRows.push(row);
      }
    }

    const byName = (a: InactiveUserRow, b: InactiveUserRow) =>
      a.name.localeCompare(b.name, "tr");
    studentRows.sort(byName);
    teacherRows.sort(byName);

    const dataSet = buildEnteredTodaySet(
      dataTodayRows.map((r) => r.studentId),
      denemeTodayRows.map((r) => r.studentId),
    );
    const actorSet = new Set(actorRows.map((r) => r.actorId));

    const summary: TodayInactivitySummary = {
      studentTotal: studentRows.length,
      studentOpenedToday: studentRows.filter((r) => openedIds.has(r.id))
        .length,
      studentDataEnteredToday: studentRows.filter((r) => dataSet.has(r.id))
        .length,
      teacherTotal: teacherRows.length,
      teacherOpenedToday: teacherRows.filter((r) => openedIds.has(r.id))
        .length,
      teacherActionedToday: teacherRows.filter((r) => actorSet.has(r.id))
        .length,
    };

    return {
      success: true,
      data: {
        summary,
        inactiveStudents: studentRows.filter((r) => !openedIds.has(r.id)),
        inactiveTeachers: teacherRows.filter((r) => !openedIds.has(r.id)),
        studentsWithoutData: studentRows.filter((r) => !dataSet.has(r.id)),
        teachersWithoutActivity: teacherRows.filter(
          (r) => !actorSet.has(r.id),
        ),
      },
      message: "Bugün özeti yüklendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export async function getPolicyAcknowledgmentOverview(): Promise<
  AdminActionResult<PolicyAcknowledgmentOverview>
> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  try {
    const studentDoc = getLegalDocument("kvkk_student");
    const teacherDoc = getLegalDocument("kvkk_teacher");
    const ackStudent = alias(policyAcknowledgments, "overview_ack_student");
    const ackTeacher = alias(policyAcknowledgments, "overview_ack_teacher");
    const assignedTeacher = alias(users, "overview_assigned_teacher");

    const rows = await db
      .selectDistinctOn([users.id], {
        id: users.id,
        name: users.name,
        role: users.role,
        studentNumber: users.studentNumber,
        lastSeenAt: users.lastSeenAt,
        lastLoginAt: users.lastLoginAt,
        assignedTeacherName: assignedTeacher.name,
        studentAckAt: ackStudent.acceptedAt,
        teacherAckAt: ackTeacher.acceptedAt,
      })
      .from(users)
      .leftJoin(
        ackStudent,
        and(
          eq(ackStudent.userId, users.id),
          eq(ackStudent.documentKey, studentDoc.key),
          eq(ackStudent.version, studentDoc.version),
        ),
      )
      .leftJoin(
        ackTeacher,
        and(
          eq(ackTeacher.userId, users.id),
          eq(ackTeacher.documentKey, teacherDoc.key),
          eq(ackTeacher.version, teacherDoc.version),
        ),
      )
      .leftJoin(teacherStudents, eq(teacherStudents.studentId, users.id))
      .leftJoin(
        assignedTeacher,
        eq(assignedTeacher.id, teacherStudents.teacherId),
      )
      .where(
        and(
          inArray(users.role, ["student", "teacher"]),
          or(
            isNull(users.email),
            not(inArray(users.email, SEED_TEST_EMAILS)),
          ),
        ),
      )
      .orderBy(asc(users.id), asc(teacherStudents.createdAt));

    const people = rows.map((row) => {
      const acknowledgedAt =
        row.role === "student" ? row.studentAckAt : row.teacherAckAt;
      const latest =
        row.lastSeenAt && row.lastLoginAt
          ? row.lastSeenAt.getTime() >= row.lastLoginAt.getTime()
            ? row.lastSeenAt
            : row.lastLoginAt
          : (row.lastSeenAt ?? row.lastLoginAt);
      return {
        id: row.id,
        name: row.name,
        role: row.role,
        studentNumber: row.studentNumber,
        lastSeenAt: latest ? latest.toISOString() : null,
        assignedTeacher: row.assignedTeacherName,
        acknowledgedAt: acknowledgedAt ? acknowledgedAt.toISOString() : null,
      };
    });

    const overview = buildPolicyAcknowledgmentOverview(people, {
      studentVersion: studentDoc.version,
      teacherVersion: teacherDoc.version,
    });

    return {
      success: true,
      data: overview,
      message: "KVKK onay durumu yüklendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export interface UserActivityListRow {
  id: string;
  name: string;
  role: "student" | "teacher" | "admin";
  lastSeenAt: string | null;
}

export async function getUsersActivityList(): Promise<
  AdminActionResult<{ users: UserActivityListRow[] }>
> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  try {
    const lastActive = sql<Date | null>`greatest(${users.lastSeenAt}, ${users.lastLoginAt})`;

    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        role: users.role,
        lastSeenAt: users.lastSeenAt,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users)
      .where(inArray(users.role, ["student", "teacher"]))
      .orderBy(sql`${lastActive} desc nulls last`)
      .limit(1000);

    const list: UserActivityListRow[] = rows.map((row) => {
      const latest =
        row.lastSeenAt && row.lastLoginAt
          ? row.lastSeenAt.getTime() >= row.lastLoginAt.getTime()
            ? row.lastSeenAt
            : row.lastLoginAt
          : (row.lastSeenAt ?? row.lastLoginAt);
      return {
        id: row.id,
        name: row.name || "İsimsiz kullanıcı",
        role: row.role,
        lastSeenAt: latest ? latest.toISOString() : null,
      };
    });

    return {
      success: true,
      data: { users: list },
      message: "Kullanıcı listesi yüklendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export interface StudentActivityDetail {
  lastEntryDate: string | null;
  inactivitySummary: string;
  last7Days: Array<{ date: string; entered: boolean; totalSolved: number }>;
}

export interface TeacherActivityItem {
  id: number;
  actionLabel: string;
  studentName: string | null;
  createdAt: string;
}

export interface UserActivityDetail {
  user: {
    id: string;
    name: string;
    role: "student" | "teacher" | "admin";
    lastSeenAt: string | null;
  };
  student: StudentActivityDetail | null;
  teacher: { recentActivities: TeacherActivityItem[] } | null;
}

const activityUserIdSchema = z.string().uuid();

export async function getUserActivityDetail(
  userId: string,
): Promise<AdminActionResult<{ detail: UserActivityDetail }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsedId = activityUserIdSchema.safeParse(userId);
  if (!parsedId.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: "Geçersiz kullanıcı kimliği.",
    };
  }

  try {
    const userRows = await db
      .select({
        id: users.id,
        name: users.name,
        role: users.role,
        lastSeenAt: users.lastSeenAt,
        lastLoginAt: users.lastLoginAt,
      })
      .from(users)
      .where(eq(users.id, parsedId.data))
      .limit(1);

    const row = userRows[0];
    if (!row) {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: "Kullanıcı bulunamadı.",
      };
    }

    const latest =
      row.lastSeenAt && row.lastLoginAt
        ? row.lastSeenAt.getTime() >= row.lastLoginAt.getTime()
          ? row.lastSeenAt
          : row.lastLoginAt
        : (row.lastSeenAt ?? row.lastLoginAt);

    const baseUser: UserActivityDetail["user"] = {
      id: row.id,
      name: row.name || "İsimsiz kullanıcı",
      role: row.role,
      lastSeenAt: latest ? latest.toISOString() : null,
    };

    if (row.role === "student") {
      const today = todayInIstanbul();
      const dayMs = 86_400_000;
      const startMs = Date.parse(`${today}T00:00:00Z`);
      const dayKeys: string[] = [];
      for (let i = 6; i >= 0; i--) {
        dayKeys.push(new Date(startMs - i * dayMs).toISOString().slice(0, 10));
      }

      const [entryRows, lastRows] = await Promise.all([
        db
          .select({
            date: dailyQuestionEntries.date,
            totalSolved: sql<number>`coalesce(sum(${dailyQuestionEntries.correct} + ${dailyQuestionEntries.wrong} + ${dailyQuestionEntries.blank}), 0)`,
          })
          .from(dailyQuestionEntries)
          .where(
            and(
              eq(dailyQuestionEntries.studentId, row.id),
              gte(dailyQuestionEntries.date, dayKeys[0]),
              lte(dailyQuestionEntries.date, today),
            ),
          )
          .groupBy(dailyQuestionEntries.date),
        db
          .select({
            lastDate: sql<string | null>`max(${dailyQuestionEntries.date})`,
          })
          .from(dailyQuestionEntries)
          .where(eq(dailyQuestionEntries.studentId, row.id))
          .limit(1),
      ]);

      const solvedByDate = new Map<string, number>();
      for (const entry of entryRows) {
        solvedByDate.set(entry.date, Number(entry.totalSolved));
      }

      const last7Days = dayKeys.map((date) => ({
        date,
        entered: solvedByDate.has(date),
        totalSolved: solvedByDate.get(date) ?? 0,
      }));

      const lastEntryDate = lastRows[0]?.lastDate ?? null;
      let inactivitySummary: string;
      if (!lastEntryDate) {
        inactivitySummary = "Hiç veri girmemiş.";
      } else {
        const gap = Math.round(
          (startMs - Date.parse(`${lastEntryDate}T00:00:00Z`)) / dayMs,
        );
        inactivitySummary =
          gap <= 0 ? "Aktif (Bugün girdi)" : `${gap} gündür veri girmiyor`;
      }

      return {
        success: true,
        data: {
          detail: {
            user: baseUser,
            student: { lastEntryDate, inactivitySummary, last7Days },
            teacher: null,
          },
        },
        message: "Öğrenci detayı yüklendi.",
      };
    }

    if (row.role === "teacher") {
      const student = alias(users, "detail_activity_student");

      const activityRows = await db
        .select({
          id: activityLogs.id,
          action: activityLogs.action,
          createdAt: activityLogs.createdAt,
          studentName: student.name,
        })
        .from(activityLogs)
        .leftJoin(student, eq(activityLogs.studentId, student.id))
        .where(eq(activityLogs.actorId, row.id))
        .orderBy(desc(activityLogs.createdAt))
        .limit(30);

      return {
        success: true,
        data: {
          detail: {
            user: baseUser,
            student: null,
            teacher: {
              recentActivities: activityRows.map((log) => ({
                id: log.id,
                actionLabel: ACTIVITY_LABELS[log.action] ?? log.action,
                studentName: log.studentName,
                createdAt: log.createdAt.toISOString(),
              })),
            },
          },
        },
        message: "Öğretmen detayı yüklendi.",
      };
    }

    return {
      success: true,
      data: { detail: { user: baseUser, student: null, teacher: null } },
      message: "Kullanıcı detayı yüklendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

export interface BulkStudentReportRow {
  id: string;
  studentNumber: string | null;
  name: string;
  advisorName: string | null;
  activeDays: number;
  totalSolved: number;
  correct: number;
  wrong: number;
  net: number;
  tytSolved: number;
  aytSolved: number;
  ydtSolved: number;
  denemeCount: number;
  denemeAvgNet: number | null;
  statusLabel: string;
  statusTone: "red" | "orange" | "amber" | "green";
}

export interface BulkStudentReportSummary {
  totalStudents: number;
  activeStudents: number;
  totalSolved: number;
  avgSolvedPerStudent: number;
}

export interface BulkStudentReportData {
  startDate: string;
  endDate: string;
  totalDays: number;
  summary: BulkStudentReportSummary;
  students: BulkStudentReportRow[];
}

const BULK_STATUS_LABELS = {
  inactive: "Pasif (Veri Yok)",
  great: "Çok İyi / Düzenli",
  medium: "Orta / Takip Edilmeli",
  low: "Düşük / Riskli",
} as const;

type BulkStatusKey = keyof typeof BULK_STATUS_LABELS;

const BULK_STATUS_TONES: Record<BulkStatusKey, BulkStudentReportRow["statusTone"]> =
  {
    inactive: "red",
    great: "green",
    medium: "amber",
    low: "orange",
  };

function computeBulkStatusKey(
  activeDays: number,
  totalDays: number,
  totalSolved: number,
): BulkStatusKey {
  if (activeDays <= 0) return "inactive";
  const ratio = activeDays / Math.max(1, totalDays);
  const perActiveDay = totalSolved / activeDays;
  if (ratio >= 0.6 && perActiveDay >= 50) return "great";
  if (ratio >= 0.3) return "medium";
  return "low";
}

const bulkReportDatesSchema = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function getAdminBulkStudentReport(
  startDate: string,
  endDate: string,
): Promise<AdminActionResult<BulkStudentReportData>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = bulkReportDatesSchema.safeParse({ startDate, endDate });
  if (
    parsed.success === false ||
    parsed.data.startDate > parsed.data.endDate
  ) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: "Geçersiz tarih aralığı.",
    };
  }

  const from = parsed.data.startDate;
  const to = parsed.data.endDate;
  const totalDays =
    Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

  try {
    const [students, assignmentRows, statRows, denemeRows] =
      await Promise.all([
        db
          .select({
            id: users.id,
            name: users.name,
            studentNumber: users.studentNumber,
          })
          .from(users)
          .where(
            and(
              eq(users.role, "student"),
              or(
                isNull(users.email),
                not(inArray(users.email, SEED_TEST_EMAILS)),
              ),
            ),
          )
          .orderBy(asc(users.studentNumber), asc(users.name)),
        db
          .select({
            studentId: teacherStudents.studentId,
            teacherName: users.name,
          })
          .from(teacherStudents)
          .innerJoin(users, eq(teacherStudents.teacherId, users.id))
          .orderBy(teacherStudents.createdAt),
        db
          .select({
            studentId: dailyQuestionEntries.studentId,
            activeDays: sql<number>`COUNT(DISTINCT ${dailyQuestionEntries.date})`,
            totalSolved: sql<number>`COALESCE(SUM(${dailyQuestionEntries.correct} + ${dailyQuestionEntries.wrong} + ${dailyQuestionEntries.blank}), 0)`,
            correct: sql<number>`COALESCE(SUM(${dailyQuestionEntries.correct}), 0)`,
            wrong: sql<number>`COALESCE(SUM(${dailyQuestionEntries.wrong}), 0)`,
            tytSolved: sql<number>`COALESCE(SUM(CASE WHEN ${dailyQuestionEntries.examType} = 'TYT' THEN ${dailyQuestionEntries.correct} + ${dailyQuestionEntries.wrong} + ${dailyQuestionEntries.blank} END), 0)`,
            aytSolved: sql<number>`COALESCE(SUM(CASE WHEN ${dailyQuestionEntries.examType} = 'AYT' THEN ${dailyQuestionEntries.correct} + ${dailyQuestionEntries.wrong} + ${dailyQuestionEntries.blank} END), 0)`,
            ydtSolved: sql<number>`COALESCE(SUM(CASE WHEN ${dailyQuestionEntries.examType} = 'YDT' THEN ${dailyQuestionEntries.correct} + ${dailyQuestionEntries.wrong} + ${dailyQuestionEntries.blank} END), 0)`,
          })
          .from(dailyQuestionEntries)
          .where(
            and(
              gte(dailyQuestionEntries.date, from),
              lte(dailyQuestionEntries.date, to),
            ),
          )
          .groupBy(dailyQuestionEntries.studentId),
        db
          .select({
            studentId: mockExams.studentId,
            denemeCount: sql<number>`COUNT(*)`,
            denemeAvgNet: sql<number | null>`AVG(${mockExams.toplamNet})`,
          })
          .from(mockExams)
          .where(
            and(
              gte(mockExams.examDate, from),
              lte(mockExams.examDate, to),
              // Ortalama net yalnızca TYT denemelerinden hesaplanır.
              eq(mockExams.examType, "TYT"),
            ),
          )
          .groupBy(mockExams.studentId),
      ]);

    const advisorByStudent = new Map<string, string>();
    for (const row of assignmentRows) {
      if (!advisorByStudent.has(row.studentId)) {
        advisorByStudent.set(row.studentId, row.teacherName);
      }
    }
    const statByStudent = new Map(statRows.map((row) => [row.studentId, row]));
    const denemeByStudent = new Map(
      denemeRows.map((row) => [row.studentId, row]),
    );

    const reportRows: BulkStudentReportRow[] = students.map((student) => {
      const stat = statByStudent.get(student.id);
      const deneme = denemeByStudent.get(student.id);
      const activeDays = Number(stat?.activeDays ?? 0);
      const totalSolved = Number(stat?.totalSolved ?? 0);
      const correct = Number(stat?.correct ?? 0);
      const wrong = Number(stat?.wrong ?? 0);
      const denemeCount = Number(deneme?.denemeCount ?? 0);
      const avgNetRaw = deneme?.denemeAvgNet;
      const statusKey = computeBulkStatusKey(
        activeDays,
        totalDays,
        totalSolved,
      );

      return {
        id: student.id,
        studentNumber: student.studentNumber,
        name: student.name,
        advisorName: advisorByStudent.get(student.id) ?? null,
        activeDays,
        totalSolved,
        correct,
        wrong,
        net: Math.round((correct - wrong / 4) * 100) / 100,
        tytSolved: Number(stat?.tytSolved ?? 0),
        aytSolved: Number(stat?.aytSolved ?? 0),
        ydtSolved: Number(stat?.ydtSolved ?? 0),
        denemeCount,
        denemeAvgNet:
          avgNetRaw === null || avgNetRaw === undefined
            ? null
            : Math.round(Number(avgNetRaw) * 100) / 100,
        statusLabel: BULK_STATUS_LABELS[statusKey],
        statusTone: BULK_STATUS_TONES[statusKey],
      };
    });

    const totalSolvedAll = reportRows.reduce(
      (sum, row) => sum + row.totalSolved,
      0,
    );
    const activeStudents = reportRows.filter(
      (row) => row.activeDays > 0,
    ).length;

    return {
      success: true,
      data: {
        startDate: from,
        endDate: to,
        totalDays,
        summary: {
          totalStudents: reportRows.length,
          activeStudents,
          totalSolved: totalSolvedAll,
          avgSolvedPerStudent:
            reportRows.length > 0
              ? Math.round(totalSolvedAll / reportRows.length)
              : 0,
        },
        students: reportRows,
      },
      message: "Genel öğrenci değerlendirme raporu yüklendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}
const changeStudentTeacherSchema = z.object({
  studentId: z.string().uuid("Geçerli bir öğrenci seçin."),
  teacherId: z.string().uuid("Geçerli bir öğretmen seçin.").nullable(),
});

export async function adminChangeStudentTeacher(
  input: unknown,
): Promise<AdminActionResult<{ teacherId: string | null }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = changeStudentTeacherSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }
  const { studentId, teacherId } = parsed.data;

  try {
    const studentRows = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, studentId), eq(users.role, "student")))
      .limit(1);
    if (studentRows.length === 0) {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message: "Seçilen öğrenci bulunamadı.",
      };
    }

    if (teacherId !== null) {
      const teacherRows = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, teacherId), eq(users.role, "teacher")))
        .limit(1);
      if (teacherRows.length === 0) {
        return {
          success: false,
          status: "VALIDATION_FAILED",
          message: "Seçilen öğretmen bulunamadı.",
        };
      }
    }

    await db
      .delete(teacherStudents)
      .where(eq(teacherStudents.studentId, studentId));

    if (teacherId !== null) {
      await db
        .insert(teacherStudents)
        .values({ teacherId, studentId })
        .onConflictDoNothing();
    }

    revalidatePath("/admin", "layout");

    return {
      success: true,
      data: { teacherId },
      message:
        teacherId === null
          ? "Danışman öğretmen ataması kaldırıldı."
          : "Danışman öğretmen güncellendi.",
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}

const deleteStudentSchema = z.object({
  studentId: z.string().uuid("Geçerli bir öğrenci seçin."),
});

export async function adminDeleteStudent(
  input: unknown,
): Promise<AdminActionResult<{ studentId: string }>> {
  const ctx = await getAdminUserId();
  if (ctx.ok === false) {
    return { success: false, status: "UNAUTHORIZED", message: ctx.message };
  }

  const parsed = deleteStudentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      status: "VALIDATION_FAILED",
      message: parsed.error.issues.map((i) => i.message).join(", "),
    };
  }
  const { studentId } = parsed.data;

  try {
    const studentRows = await db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.id, studentId), eq(users.role, "student")))
      .limit(1);
    if (studentRows.length === 0) {
      return {
        success: false,
        status: "VALIDATION_FAILED",
        message:
          "Silme işlemi yalnızca öğrenci hesapları için yapılabilir. Seçilen öğrenci bulunamadı.",
      };
    }
    const student = studentRows[0];

    await db.transaction(async (tx) => {
      await tx
        .delete(teacherStudents)
        .where(eq(teacherStudents.studentId, studentId));
      await tx
        .delete(weeklyQuestionEntries)
        .where(eq(weeklyQuestionEntries.studentId, studentId));
      await tx
        .delete(coachingFeedbacks)
        .where(eq(coachingFeedbacks.studentId, studentId));
      await tx
        .delete(questionImages)
        .where(eq(questionImages.studentId, studentId));
      await tx
        .delete(studentTopicProgress)
        .where(eq(studentTopicProgress.studentId, studentId));
      await tx
        .delete(qaThreads)
        .where(eq(qaThreads.studentId, studentId));
      await tx
        .delete(sessions)
        .where(eq(sessions.userId, studentId));
      await tx
        .delete(accounts)
        .where(eq(accounts.userId, studentId));
      await tx.delete(users).where(eq(users.id, studentId));
    });

    revalidatePath("/admin", "layout");

    return {
      success: true,
      data: { studentId },
      message: `${student.name} adlı öğrenci ve tüm verileri silindi.`,
    };
  } catch (err) {
    return {
      success: false,
      status: "DATABASE_ERROR",
      message: actionErrorMessage(err),
    };
  }
}
