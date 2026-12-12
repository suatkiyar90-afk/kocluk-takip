import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const examTypeEnum = pgEnum("exam_type", ["TYT", "AYT", "YDT"]);

export const studyFieldEnum = pgEnum("study_field", ["SAY", "EA", "SOZ", "DIL"]);

export type AytScoreField = "say" | "ea" | "soz";

export interface AytScoreEntry {
  score?: number | null;
  genel?: number | null;
  kurum?: number | null;
  sube?: number | null;
  sinif?: number | null;
  osym24?: number | null;
  osym25?: number | null;
  osym26?: number | null;
}

export type AytScores = Partial<Record<AytScoreField, AytScoreEntry>>;

export interface AytSubjectCounts {
  /** Doğru sayısı. */
  d: number;
  /** Yanlış sayısı. */
  y: number;
  /** Boş sayısı. */
  n: number;
}

export interface AytSubjects {
  edebiyat?: AytSubjectCounts;
  tarih1?: AytSubjectCounts;
  cografya1?: AytSubjectCounts;
  tarih2?: AytSubjectCounts;
  cografya2?: AytSubjectCounts;
  felsefe?: AytSubjectCounts;
  din?: AytSubjectCounts;
  matematik?: AytSubjectCounts;
  geometri?: AytSubjectCounts;
  fizik?: AytSubjectCounts;
  kimya?: AytSubjectCounts;
  biyoloji?: AytSubjectCounts;
}

export type AytSubjectKey = keyof AytSubjects;

export interface AytGroupNets {
  edebiyatSos1: number;
  sosyal2: number;
  matematik: number;
  fen: number;
  sayNet: number;
  eaNet: number;
  sozNet: number;
}

export const weeklyQuestionEntries = pgTable(
  "weekly_question_entries",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id").notNull(),
    weekStart: date("week_start").notNull(),
    examType: examTypeEnum("exam_type").notNull(),
    subjectId: text("subject_id").notNull(),
    correct: integer("correct").notNull().default(0),
    wrong: integer("wrong").notNull().default(0),
    blank: integer("blank").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => ({
    weeklyEntriesUnique: uniqueIndex("weekly_entries_unique").on(
      t.studentId,
      t.weekStart,
      t.examType,
      t.subjectId,
    ),
    weeklyEntriesStudentWeekIdx: index("weekly_entries_student_week_idx").on(
      t.studentId,
      t.weekStart,
    ),
  }),
);

export const userRoleEnum = pgEnum("user_role", [
  "student",
  "teacher",
  "admin",
]);

export const notificationTypeEnum = pgEnum("notification_type", [
  "daily_entry",
  "study_plan_progress",
  "schedule_approved",
  "system",
]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().default(""),
  email: text("email"),
  studentNumber: text("student_number").unique(),
  emailVerified: timestamp("email_verified", { withTimezone: true }),
  image: text("image"),
  role: userRoleEnum("role").notNull().default("student"),
  studyField: studyFieldEnum("study_field"),
  gradeLevel: integer("grade_level").notNull().default(12),
  passwordHash: text("password_hash"),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  currentStreak: integer("current_streak").notNull().default(0),
  longestStreak: integer("longest_streak").notNull().default(0),
  lastEntryDate: date("last_entry_date"),
  weeklyJokersAvailable: integer("weekly_jokers_available")
    .notNull()
    .default(1),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const gradeSettings = pgTable("grade_settings", {
  gradeLevel: integer("grade_level").primaryKey(),
  entryStartHour: integer("entry_start_hour").notNull().default(22),
  entryEndHour: integer("entry_end_hour").notNull().default(24),
  enforceTimeWindow: boolean("enforce_time_window").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const loginAttempts = pgTable(
  "login_attempts",
  {
    identifier: text("identifier").notNull(),
    ip: text("ip"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    identifierCreatedIdx: index("login_attempts_identifier_created_idx").on(
      t.identifier,
      t.createdAt,
    ),
  }),
);

export const policyAcknowledgments = pgTable(
  "policy_acknowledgments",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    documentKey: text("document_key").notNull(),
    version: text("version").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    ackUniqueIdx: uniqueIndex("policy_ack_unique_idx").on(
      t.userId,
      t.documentKey,
      t.version,
    ),
    ackUserIdx: index("policy_ack_user_idx").on(t.userId),
  }),
);

export const mockExams = pgTable(
  "mock_exams",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    examName: text("exam_name").notNull(),
    examDate: date("exam_date").notNull(),
    examType: examTypeEnum("exam_type").notNull().default("TYT"),
    turkceNet: real("turkce_net").notNull().default(0),
    tarihNet: real("tarih_net").notNull().default(0),
    cografyaNet: real("cografya_net").notNull().default(0),
    felsefeNet: real("felsefe_net").notNull().default(0),
    dinNet: real("din_net").notNull().default(0),
    matematikNet: real("matematik_net").notNull().default(0),
    geometriNet: real("geometri_net").notNull().default(0),
    fizikNet: real("fizik_net").notNull().default(0),
    kimyaNet: real("kimya_net").notNull().default(0),
    biyolojiNet: real("biyoloji_net").notNull().default(0),
    toplamNet: real("toplam_net").notNull().default(0),
    tytPuani: real("tyt_puani").notNull().default(0),
    aytScores: jsonb("ayt_scores").$type<AytScores | null>(),
    aytSubjects: jsonb("ayt_subjects").$type<AytSubjects | null>(),
    aytGroupNets: jsonb("ayt_group_nets").$type<AytGroupNets | null>(),
    weakTopicIds: integer("weak_topic_ids").array(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    mockExamsUnique: uniqueIndex("mock_exams_unique").on(
      t.studentId,
      t.examName,
      t.examDate,
      t.examType,
    ),
    mockExamsStudentIdx: index("mock_exams_student_idx").on(t.studentId),
  }),
);

export const accounts = pgTable(
  "accounts",
  {
    userId: uuid("user_id").notNull(),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => ({
    accountsPk: primaryKey({ columns: [t.provider, t.providerAccountId] }),
    accountsUserIdIdx: index("accounts_user_id_idx").on(t.userId),
  }),
);

export const sessions = pgTable(
  "sessions",
  {
    sessionToken: text("session_token").primaryKey(),
    userId: uuid("user_id").notNull(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (t) => ({
    sessionsUserIdIdx: index("sessions_user_id_idx").on(t.userId),
  }),
);

export const verificationTokens = pgTable(
  "verification_tokens",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { withTimezone: true }).notNull(),
  },
  (t) => ({
    verificationTokensPk: primaryKey({ columns: [t.identifier, t.token] }),
  }),
);

export const teacherStudents = pgTable(
  "teacher_students",
  {
    id: serial("id").primaryKey(),
    teacherId: uuid("teacher_id").notNull(),
    studentId: uuid("student_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    teacherStudentsUnique: uniqueIndex("teacher_students_unique").on(
      t.teacherId,
      t.studentId,
    ),
    teacherStudentsStudentIdx: index("teacher_students_student_idx").on(
      t.studentId,
    ),
  }),
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: serial("id").primaryKey(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    studentId: uuid("student_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    activityLogsActorCreatedIdx: index("activity_logs_actor_created_idx").on(
      t.actorId,
      t.createdAt,
    ),
    activityLogsCreatedIdx: index("activity_logs_created_idx").on(t.createdAt),
  }),
);

export const notifications = pgTable(
  "notifications",
  {
    id: serial("id").primaryKey(),
    /** Bildirimi alacak öğretmen/yönetici. */
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** İşlemi yapan öğrenci (sistem bildirimlerinde null olabilir). */
    studentId: uuid("student_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    type: notificationTypeEnum("type").notNull().default("system"),
    title: text("title").notNull(),
    message: text("message").notNull(),
    link: text("link").notNull(),
    isRead: boolean("is_read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    notificationsUserCreatedIdx: index("notifications_user_created_idx").on(
      t.userId,
      t.createdAt,
    ),
    notificationsUserUnreadIdx: index("notifications_user_unread_idx").on(
      t.userId,
      t.isRead,
    ),
    notificationsStudentTypeIdx: index("notifications_student_type_idx").on(
      t.studentId,
      t.type,
    ),
  }),
);

export const coachingFeedbacks = pgTable(
  "coaching_feedbacks",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id").notNull(),
    teacherId: uuid("teacher_id").notNull(),
    weekStart: date("week_start").notNull(),
    comment: text("comment").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    coachingFeedbacksUnique: uniqueIndex("coaching_feedbacks_unique").on(
      t.studentId,
      t.teacherId,
      t.weekStart,
    ),
    coachingFeedbacksStudentWeekIdx: index(
      "coaching_feedbacks_student_week_idx",
    ).on(t.studentId, t.weekStart),
  }),
);

export const questionImages = pgTable(
  "question_images",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id").notNull(),
    weekStart: date("week_start").notNull(),
    imageUrl: text("image_url").notNull(),
    note: text("note").notNull().default(""),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    questionImagesStudentWeekIdx: index("question_images_student_week_idx").on(
      t.studentId,
      t.weekStart,
    ),
  }),
);

export const curriculumTopics = pgTable(
  "curriculum_topics",
  {
    id: serial("id").primaryKey(),
    examType: examTypeEnum("exam_type").notNull(),
    subjectId: text("subject_id").notNull(),
    subjectName: text("subject_name").notNull(),
    topicName: text("topic_name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    yearlyQuestionCounts: jsonb("yearly_question_counts")
      .$type<Record<string, number>>()
      .default({}),
    avgRecentQuestions: real("avg_recent_questions").notNull().default(0),
  },
  (t) => ({
    curriculumTopicsUnique: uniqueIndex("curriculum_topics_unique").on(
      t.examType,
      t.subjectId,
      t.topicName,
    ),
    curriculumTopicsSubjectIdx: index("curriculum_topics_subject_idx").on(
      t.examType,
      t.subjectId,
    ),
  }),
);

export interface ExamAnalysisOutcome {
  kazanimName: string;
  totalQuestions: number;
  correct: number;
  wrong: number;
  blank: number;
  net: number;
  successPct: number;
  statusLabel: string;
}

export const examAnalysisPeriods = pgTable("exam_analysis_periods", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const studentPeriodExams = pgTable(
  "student_period_exams",
  {
    id: serial("id").primaryKey(),
    periodId: integer("period_id")
      .notNull()
      .references(() => examAnalysisPeriods.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    examName: text("exam_name").notNull(),
    examDate: text("exam_date"),
    totalNet: real("total_net").notNull().default(0),
  },
  (t) => ({
    studentPeriodExamsStudentIdx: index("student_period_exams_student_idx").on(
      t.periodId,
      t.studentId,
    ),
  }),
);

export const studentPeriodTopicAnalyses = pgTable(
  "student_period_topic_analyses",
  {
    id: serial("id").primaryKey(),
    periodId: integer("period_id")
      .notNull()
      .references(() => examAnalysisPeriods.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    subjectGroup: text("subject_group").notNull().default("TYT"),
    subjectName: text("subject_name").notNull(),
    topicName: text("topic_name").notNull(),
    matchedTopicId: integer("matched_topic_id").references(
      () => curriculumTopics.id,
      { onDelete: "set null" },
    ),
    totalQuestions: integer("total_questions").notNull().default(0),
    correct: integer("correct").notNull().default(0),
    wrong: integer("wrong").notNull().default(0),
    blank: integer("blank").notNull().default(0),
    net: real("net").notNull().default(0),
    successPct: integer("success_pct").notNull().default(0),
    statusLabel: text("status_label").notNull().default("🔴 Acil Çalış"),
    priorityLevel: integer("priority_level"),
    priorityOrder: integer("priority_order"),
    lostPoints: real("lost_points").notNull().default(0),
    outcomes: jsonb("outcomes")
      .$type<ExamAnalysisOutcome[]>()
      .notNull()
      .default([]),
  },
  (t) => ({
    studentPeriodTopicsUnique: uniqueIndex(
      "student_period_topics_unique",
    ).on(t.periodId, t.studentId, t.subjectName, t.topicName),
    studentPeriodTopicsStudentIdx: index(
      "student_period_topics_student_idx",
    ).on(t.periodId, t.studentId),
  }),
);

export const dailyQuestionEntries = pgTable(
  "daily_question_entries",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    examType: examTypeEnum("exam_type").notNull(),
    subjectId: text("subject_id").notNull(),
    topicId: integer("topic_id")
      .notNull()
      .references(() => curriculumTopics.id, { onDelete: "cascade" }),
    correct: integer("correct").notNull().default(0),
    wrong: integer("wrong").notNull().default(0),
    blank: integer("blank").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    dailyEntriesUnique: uniqueIndex("daily_entries_unique").on(
      t.studentId,
      t.date,
      t.examType,
      t.subjectId,
      t.topicId,
    ),
    dailyEntriesStudentDateIdx: index("daily_entries_student_date_idx").on(
      t.studentId,
      t.date,
    ),
  }),
);

export const studentDailyNotes = pgTable(
  "student_daily_notes",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    note: text("note").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    studentDateUnique: uniqueIndex("student_daily_notes_unique").on(
      t.studentId,
      t.date,
    ),
  }),
);

export const weeklyTargets = pgTable(
  "weekly_targets",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStartDate: date("week_start_date").notNull(),
    subjectId: text("subject_id").notNull(),
    targetQuestionCount: integer("target_question_count").notNull().default(0),
    targetTopics: integer("target_topics").array().notNull(),
    scheduleFileUrl: text("schedule_file_url"),
    isScheduleApproved: boolean("is_schedule_approved")
      .notNull()
      .default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    weeklyTargetsUnique: uniqueIndex("weekly_targets_unique").on(
      t.studentId,
      t.weekStartDate,
      t.subjectId,
    ),
    weeklyTargetsStudentWeekIdx: index("weekly_targets_student_week_idx").on(
      t.studentId,
      t.weekStartDate,
    ),
  }),
);

export const weeklyDenemeTargets = pgTable(
  "weekly_deneme_targets",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStartDate: date("week_start_date").notNull(),
    denemeKey: text("deneme_key").notNull(),
    targetCount: integer("target_count").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    weeklyDenemeTargetsUnique: uniqueIndex("weekly_deneme_targets_unique").on(
      t.studentId,
      t.weekStartDate,
      t.denemeKey,
    ),
    weeklyDenemeTargetsStudentWeekIdx: index(
      "weekly_deneme_targets_student_week_idx",
    ).on(t.studentId, t.weekStartDate),
  }),
);

export type StudyPlanTaskType =
  | "konu"
  | "soru"
  | "tekrar"
  | "rutin"
  | "deneme";

/**
 * Plan sunum biçimi:
 * - `hourly`: gün + saatli etütler (mevcut sistem)
 * - `daily`: yalnızca gün, saat yok
 * - `weekly`: gün ve saat yok, tek haftalık görev listesi
 */
export type StudyPlanFormat = "hourly" | "daily" | "weekly";

export interface StudyPlanSlot {
  id: string;
  /** `weekly` formatta boştur. */
  dayIndex?: number;
  /** `daily` ve `weekly` formatta boştur. */
  startTime?: string;
  /** `daily` ve `weekly` formatta boştur. */
  endTime?: string;
  taskType: StudyPlanTaskType;
  examType: "TYT" | "AYT" | "YDT";
  subjectId: string;
  subjectName: string;
  topicId: number | null;
  topicName: string | null;
  questionCount: number;
  note: string;
  recommendationReason?: string;
  isCompleted?: boolean;
  completedAt?: string | null;
}

export const weeklyStudyPlans = pgTable(
  "weekly_study_plans",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    teacherId: uuid("teacher_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStartDate: date("week_start_date").notNull(),
    slots: jsonb("slots").$type<StudyPlanSlot[]>().notNull().default([]),
    planFormat: text("plan_format")
      .$type<StudyPlanFormat>()
      .notNull()
      .default("hourly"),
    teacherNote: text("teacher_note").notNull().default(""),
    isApproved: boolean("is_approved").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    weeklyStudyPlansUnique: uniqueIndex("weekly_study_plans_unique").on(
      t.studentId,
      t.weekStartDate,
    ),
  }),
);

export const studentDenemeAttempts = pgTable(
  "student_deneme_attempts",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    date: date("date").notNull(),
    denemeKey: text("deneme_key").notNull(),
    correct: integer("correct").notNull().default(0),
    wrong: integer("wrong").notNull().default(0),
    blank: integer("blank").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    studentDateIdx: index("student_deneme_attempts_student_date_idx").on(
      t.studentId,
      t.date,
    ),
  }),
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    userEndpointUnique: uniqueIndex("push_subscriptions_user_endpoint_unique").on(
      t.userId,
      t.endpoint,
    ),
    userIdIdx: index("push_subscriptions_user_id_idx").on(t.userId),
  }),
);

export const topicStatusEnum = pgEnum("topic_status", [
  "baslamadi",
  "calisiliyor",
  "bitti",
]);

export const studentTopicProgress = pgTable(
  "student_topic_progress",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id").notNull(),
    topicId: integer("topic_id")
      .notNull()
      .references(() => curriculumTopics.id),
    status: topicStatusEnum("status").notNull().default("baslamadi"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    studentTopicProgressUnique: uniqueIndex("student_topic_progress_unique").on(
      t.studentId,
      t.topicId,
    ),
    studentTopicProgressStudentIdx: index(
      "student_topic_progress_student_idx",
    ).on(t.studentId),
  }),
);

export const weeklyTopicProgressStatusEnum = pgEnum(
  "weekly_topic_progress_status",
  ["in_progress", "completed", "needs_reinforcement"],
);

export type WeeklyTopicProgressStatus =
  (typeof weeklyTopicProgressStatusEnum.enumValues)[number];

/**
 * Öğrencinin hafta bazında konu gelişimi. Günlük soru girişleri, haftalık
 * plandaki etüt tamamlamaları ve haftalık değerlendirmeler sonrası otomatik
 * senkronize edilir. Aylık deneme analiziyle harmanlanarak yeni haftanın
 * önerilerini besler.
 */
export const studentTopicWeeklyProgress = pgTable(
  "student_topic_weekly_progress",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    examType: examTypeEnum("exam_type").notNull(),
    subjectName: text("subject_name").notNull(),
    topicName: text("topic_name").notNull(),
    plannedSlots: integer("planned_slots").notNull().default(0),
    completedSlots: integer("completed_slots").notNull().default(0),
    solvedQuestions: integer("solved_questions").notNull().default(0),
    correctCount: integer("correct_count").notNull().default(0),
    wrongCount: integer("wrong_count").notNull().default(0),
    accuracyRate: real("accuracy_rate").notNull().default(0),
    progressStatus: weeklyTopicProgressStatusEnum("progress_status")
      .notNull()
      .default("in_progress"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    studentTopicWeeklyProgressUnique: uniqueIndex(
      "student_topic_weekly_progress_unique",
    ).on(t.studentId, t.weekStart, t.subjectName, t.topicName),
    studentTopicWeeklyProgressStudentWeekIdx: index(
      "student_topic_weekly_progress_student_week_idx",
    ).on(t.studentId, t.weekStart),
  }),
);

export const qaThreadStatusEnum = pgEnum("qa_thread_status", [
  "bekliyor",
  "cevaplandı",
]);

export const qaThreads = pgTable(
  "qa_threads",
  {
    id: serial("id").primaryKey(),
    studentId: uuid("student_id").notNull(),
    teacherId: uuid("teacher_id"),
    questionImageUrl: text("question_image_url").notNull(),
    studentNote: text("student_note").notNull().default(""),
    teacherReplyText: text("teacher_reply_text"),
    teacherReplyAudioUrl: text("teacher_reply_audio_url"),
    teacherReplyImageUrl: text("teacher_reply_image_url"),
    status: qaThreadStatusEnum("status").notNull().default("bekliyor"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    qaThreadsStudentStatusIdx: index("qa_threads_student_status_idx").on(
      t.studentId,
      t.status,
    ),
    qaThreadsStudentIdx: index("qa_threads_student_idx").on(t.studentId),
  }),
);

export const announcementKindEnum = pgEnum("announcement_kind", [
  "info",
  "update",
  "important",
]);

export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    kind: announcementKindEnum("kind").notNull().default("info"),
    audienceStudent: boolean("audience_student").notNull().default(false),
    audienceTeacher: boolean("audience_teacher").notNull().default(false),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => ({
    announcementsCreatedByIdx: index("announcements_created_by_idx").on(
      t.createdBy,
    ),
    announcementsCreatedAtIdx: index("announcements_created_at_idx").on(
      t.createdAt,
    ),
  }),
);

export const announcementDismissals = pgTable(
  "announcement_dismissals",
  {
    id: serial("id").primaryKey(),
    announcementId: uuid("announcement_id")
      .notNull()
      .references(() => announcements.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    dismissedAt: timestamp("dismissed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => ({
    announcementDismissalsUnique: uniqueIndex(
      "announcement_dismissals_unique",
    ).on(t.announcementId, t.userId),
    announcementDismissalsUserIdIdx: index(
      "announcement_dismissals_user_id_idx",
    ).on(t.userId),
  }),
);

export const announcementTargets = pgTable(
  "announcement_targets",
  {
    id: serial("id").primaryKey(),
    announcementId: uuid("announcement_id")
      .notNull()
      .references(() => announcements.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
  },
  (t) => ({
    announcementTargetsUnique: uniqueIndex("announcement_targets_unique").on(
      t.announcementId,
      t.userId,
    ),
    announcementTargetsUserIdIdx: index(
      "announcement_targets_user_id_idx",
    ).on(t.userId),
  }),
);

export type WeeklyQuestionEntry = typeof weeklyQuestionEntries.$inferSelect;
export type NewWeeklyQuestionEntry = typeof weeklyQuestionEntries.$inferInsert;
export type DailyQuestionEntry = typeof dailyQuestionEntries.$inferSelect;
export type NewDailyQuestionEntry = typeof dailyQuestionEntries.$inferInsert;
export type User = typeof users.$inferSelect;
export type MockExam = typeof mockExams.$inferSelect;
export type NewMockExam = typeof mockExams.$inferInsert;
export type CoachingFeedback = typeof coachingFeedbacks.$inferSelect;
export type NewCoachingFeedback = typeof coachingFeedbacks.$inferInsert;
export type NotificationType = (typeof notificationTypeEnum.enumValues)[number];
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type QuestionImage = typeof questionImages.$inferSelect;
export type NewQuestionImage = typeof questionImages.$inferInsert;
export type CurriculumTopic = typeof curriculumTopics.$inferSelect;
export type NewCurriculumTopic = typeof curriculumTopics.$inferInsert;
export type StudentTopicProgress = typeof studentTopicProgress.$inferSelect;
export type NewStudentTopicProgress =
  typeof studentTopicProgress.$inferInsert;
export type StudentTopicWeeklyProgress =
  typeof studentTopicWeeklyProgress.$inferSelect;
export type NewStudentTopicWeeklyProgress =
  typeof studentTopicWeeklyProgress.$inferInsert;
export type QaThread = typeof qaThreads.$inferSelect;
export type NewQaThread = typeof qaThreads.$inferInsert;
export type WeeklyTarget = typeof weeklyTargets.$inferSelect;
export type NewWeeklyTarget = typeof weeklyTargets.$inferInsert;
export type WeeklyDenemeTarget = typeof weeklyDenemeTargets.$inferSelect;
export type NewWeeklyDenemeTarget = typeof weeklyDenemeTargets.$inferInsert;
export type StudentDenemeAttempt = typeof studentDenemeAttempts.$inferSelect;
export type NewStudentDenemeAttempt =
  typeof studentDenemeAttempts.$inferInsert;
export type WeeklyStudyPlan = typeof weeklyStudyPlans.$inferSelect;
export type NewWeeklyStudyPlan = typeof weeklyStudyPlans.$inferInsert;
export type ExamAnalysisPeriod = typeof examAnalysisPeriods.$inferSelect;
export type NewExamAnalysisPeriod = typeof examAnalysisPeriods.$inferInsert;
export type StudentPeriodExam = typeof studentPeriodExams.$inferSelect;
export type NewStudentPeriodExam = typeof studentPeriodExams.$inferInsert;
export type StudentPeriodTopicAnalysis =
  typeof studentPeriodTopicAnalyses.$inferSelect;
export type NewStudentPeriodTopicAnalysis =
  typeof studentPeriodTopicAnalyses.$inferInsert;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type NewPushSubscription = typeof pushSubscriptions.$inferInsert;