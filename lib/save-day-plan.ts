import { z } from "zod";
import { examTypes } from "@/components/quiz-entry/weekly-quiz-schema";
import { MAX_DAY_ENTRIES, MAX_COUNT } from "@/lib/daily-entry-list";
import {
  denemeAttemptSchema,
  MAX_DAY_ATTEMPTS,
  parseDenemeKey,
  resolveTytBlank,
  type DenemeAttemptInput,
} from "@/lib/deneme";

export const saveDayRowSchema = z
  .object({
    topicId: z.number().int().positive("Geçersiz konu."),
    examType: z.enum(examTypes),
    subjectId: z.string().min(1).max(50),
    correct: z
      .number()
      .int("Doğru tam sayı olmalı.")
      .min(0, "Negatif değer girilemez.")
      .max(MAX_COUNT, `Doğru en fazla ${MAX_COUNT} olabilir.`),
    wrong: z
      .number()
      .int("Yanlış tam sayı olmalı.")
      .min(0, "Negatif değer girilemez.")
      .max(MAX_COUNT, `Yanlış en fazla ${MAX_COUNT} olabilir.`),
    blank: z
      .number()
      .int("Boş tam sayı olmalı.")
      .min(0, "Negatif değer girilemez.")
      .max(MAX_COUNT, `Boş en fazla ${MAX_COUNT} olabilir.`),
  })
  .refine(
    (row) => row.correct + row.wrong + row.blank > 0,
    { message: "Satır toplamı en az 1 soru olmalı." },
  );

export const saveDaySchema = z
  .object({
    entries: z
      .array(saveDayRowSchema)
      .max(MAX_DAY_ENTRIES, `En fazla ${MAX_DAY_ENTRIES} satır kaydedilebilir.`),
    attempts: z
      .array(denemeAttemptSchema)
      .max(
        MAX_DAY_ATTEMPTS,
        `En fazla ${MAX_DAY_ATTEMPTS} deneme kaydedilebilir.`,
      )
      .optional()
      .default([]),
    summary: z
      .string()
      .max(2000, "Günün özeti en fazla 2000 karakter olabilir."),
    /** 11. sınıf öğrencileri için dünün telafi girişi (YYYY-MM-DD). */
    entryDate: z.string().optional(),
  })
  .superRefine((value, ctx) => {
    const seen = new Set<number>();
    value.entries.forEach((entry, index) => {
      if (seen.has(entry.topicId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["entries", index, "topicId"],
          message: "Aynı konu listede birden fazla kez olamaz.",
        });
      }
      seen.add(entry.topicId);
    });
  });

export type SaveDayInput = z.infer<typeof saveDaySchema>;
export type SaveDayRow = z.infer<typeof saveDayRowSchema>;

export interface ExistingRow {
  topicId: number;
}

export interface SaveDayPlan {
  upserts: SaveDayRow[];
  deleteTopicIds: number[];
  attempts: DenemeAttemptInput[];
  note: { op: "upsert"; value: string } | { op: "delete" };
}

export function normalizeDenemeAttempts(
  rows: DenemeAttemptInput[],
): DenemeAttemptInput[] {
  return rows.map((row) => {
    const parsed = parseDenemeKey(row.denemeKey);
    if (parsed !== null && parsed.type === "tyt") {
      return { ...row, blank: resolveTytBlank(row.correct, row.wrong) };
    }
    return row;
  });
}

export function planSaveDay(
  existing: ExistingRow[],
  input: SaveDayInput,
): SaveDayPlan {
  const payloadTopicIds = new Set(input.entries.map((row) => row.topicId));
  const deleteTopicIds = existing
    .filter((row) => !payloadTopicIds.has(row.topicId))
    .map((row) => row.topicId);
  const summary = input.summary.trim();
  const note =
    summary.length > 0
      ? ({ op: "upsert", value: summary } as const)
      : ({ op: "delete" } as const);
  return {
    upserts: input.entries,
    deleteTopicIds,
    attempts: normalizeDenemeAttempts(input.attempts ?? []),
    note,
  };
}

export interface ExistingCountsRow {
  topicId: number;
  correct: number;
  wrong: number;
  blank: number;
}

export type PassiveViolation =
  | { kind: "new-row"; topicId: number }
  | { kind: "modified-row"; topicId: number };

export function findPassiveTopicViolation(
  entries: SaveDayRow[],
  inactiveTopicIds: ReadonlySet<number>,
  existing: ExistingCountsRow[],
): PassiveViolation | null {
  const existingById = new Map(existing.map((row) => [row.topicId, row]));
  for (const row of entries) {
    if (!inactiveTopicIds.has(row.topicId)) continue;
    const saved = existingById.get(row.topicId);
    if (!saved) {
      return { kind: "new-row", topicId: row.topicId };
    }
    if (
      saved.correct !== row.correct ||
      saved.wrong !== row.wrong ||
      saved.blank !== row.blank
    ) {
      return { kind: "modified-row", topicId: row.topicId };
    }
  }
  return null;
}
