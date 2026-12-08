import { z } from "zod";
import { addDaysISO } from "@/lib/week-utils";
import { MAX_COUNT } from "@/lib/daily-entry-list";

export const denemeTypeOptions = [
  { key: "tyt", label: "TYT Denemesi" },
  { key: "ayt", label: "AYT Denemesi" },
  { key: "brans", label: "Branş Denemesi" },
] as const;

export type DenemeBaseType = (typeof denemeTypeOptions)[number]["key"];

/**
 * YKS 2027 branş denemesi dersleri.
 *
 * Branş denemeleri TYT ve AYT olarak iki gruba ayrılır. TYT tarafında
 * birleşik "TYT Sosyal Bilimler" / "TYT Fen Bilimleri" dersleri, AYT tarafında
 * ise alan dersleri bulunur.
 */
export const tytBransSubjects = [
  { id: "turkce", name: "TYT Türkçe" },
  { id: "matematik", name: "TYT Matematik" },
  { id: "geometri", name: "TYT Geometri" },
  { id: "sosyal", name: "TYT Sosyal Bilimler" },
  { id: "fen", name: "TYT Fen Bilimleri" },
] as const;

export const aytBransSubjects = [
  { id: "ayt-matematik", name: "AYT Matematik" },
  { id: "ayt-geometri", name: "AYT Geometri" },
  { id: "ayt-fizik", name: "AYT Fizik" },
  { id: "ayt-kimya", name: "AYT Kimya" },
  { id: "ayt-biyoloji", name: "AYT Biyoloji" },
  { id: "ayt-cografya", name: "AYT Coğrafya" },
  { id: "ayt-tarih", name: "AYT Tarih" },
  { id: "ayt-din-kulturu", name: "AYT Din Kültürü" },
  { id: "ayt-felsefe", name: "AYT Felsefe Grubu" },
] as const;

/**
 * Yeni branş denemesi seçicilerinde iki grup altında gösterilir.
 */
export const bransSubjectGroups = [
  {
    key: "TYT",
    label: "TYT Branş Denemeleri",
    subjects: tytBransSubjects,
  },
  {
    key: "AYT",
    label: "AYT Branş Denemeleri",
    subjects: aytBransSubjects,
  },
] as const;

/** Yeni branş denemesi girişlerinde gösterilen birleşik ders listesi. */
export const bransSelectableSubjects = [
  ...tytBransSubjects,
  ...aytBransSubjects,
] as const;

/**
 * Yalnızca eski kayıtlarda bulunan dersler. Görüntüleme/etiketleme için
 * korunur; yeni girişlerde seçilemez.
 */
export const legacyOnlyBransSubjects = [
  { id: "edebiyat", name: "Edebiyat" },
  { id: "ingilizce", name: "İngilizce" },
] as const;

/** Tüm tanınan branş dersleri (yeni + yalnızca eski). */
export const bransSubjects = [
  ...bransSelectableSubjects,
  ...legacyOnlyBransSubjects,
] as const;

export type BransSubjectId = (typeof bransSubjects)[number]["id"];

/**
 * Eski veritabanı kayıtlarını yeni kanonik kimliklere eşler.
 *
 * `Matematik`, `Türkçe`, `Geometri` eski kayıtları TYT karşılıklarına;
 * `Fizik`, `Kimya`, `Biyoloji`, `Tarih`, `Coğrafya`, `Felsefe`, `Din Kültürü`
 * kayıtları ise AYT karşılıklarına birleştirilir. Böylece aynı ders iki ayrı
 * kalem gibi görünmez.
 */
export const legacyBransSubjectMap: Record<string, BransSubjectId> = {
  turkce: "turkce",
  matematik: "matematik",
  geometri: "geometri",
  sosyal: "sosyal",
  fen: "fen",
  fizik: "ayt-fizik",
  kimya: "ayt-kimya",
  biyoloji: "ayt-biyoloji",
  tarih: "ayt-tarih",
  cografya: "ayt-cografya",
  felsefe: "ayt-felsefe",
  "din-kulturu": "ayt-din-kulturu",
  edebiyat: "edebiyat",
  ingilizce: "ingilizce",
};

const SUBJECT_ID_TO_BRANS: Record<string, BransSubjectId> = {
  turkce: "turkce",
  matematik: "matematik",
  geometri: "geometri",
  "tyt-tarih": "sosyal",
  "tyt-cografya": "sosyal",
  "tyt-felsefe": "sosyal",
  "tyt-din": "sosyal",
  "tyt-fizik": "fen",
  "tyt-kimya": "fen",
  "tyt-biyoloji": "fen",
  "matematik-ayt": "ayt-matematik",
  "geometri-ayt": "ayt-geometri",
  fizik: "ayt-fizik",
  kimya: "ayt-kimya",
  biyoloji: "ayt-biyoloji",
  tarih1: "ayt-tarih",
  tarih2: "ayt-tarih",
  cografya1: "ayt-cografya",
  cografya2: "ayt-cografya",
  felsefe: "ayt-felsefe",
  din: "ayt-din-kulturu",
};

/** Eski veya yeni branş kimliğini kanonik kimliğe çevirir. */
export function canonicalBransSubjectId(id: unknown): BransSubjectId | null {
  if (typeof id !== "string" || id.length === 0) return null;
  const mapped = legacyBransSubjectMap[id];
  if (mapped) return mapped;
  return bransSubjects.some((subject) => subject.id === id)
    ? (id as BransSubjectId)
    : null;
}

/** Deneme anahtarını kanonik biçime çevirir (`brans:matematik` vb.). */
export function canonicalDenemeKey(key: unknown): string | null {
  const parsed = parseDenemeKey(key);
  if (parsed === null) return null;
  return parsed.type === "brans" ? `brans:${parsed.bransSubjectId}` : parsed.type;
}

/** Müfredat ders kimliğinden branş denemesi anahtarı üretir. */
export function bransDenemeKeyForSubjectId(subjectId: string): string | null {
  const bransId = SUBJECT_ID_TO_BRANS[subjectId];
  return bransId ? `brans:${bransId}` : null;
}

/** Müfredat dersinin branş denemesi ders kimliğini döndürür. */
export function bransSubjectIdForSubjectId(
  subjectId: string,
): BransSubjectId | null {
  return SUBJECT_ID_TO_BRANS[subjectId] ?? null;
}

export function isSelectableBransSubject(id: string): boolean {
  return bransSelectableSubjects.some((subject) => subject.id === id);
}

export interface ParsedDenemeKey {
  type: DenemeBaseType;
  bransSubjectId: BransSubjectId | null;
}

export function buildDenemeKey(type: "tyt" | "ayt"): string;
export function buildDenemeKey(type: "brans", subjectId: BransSubjectId): string;
export function buildDenemeKey(
  type: DenemeBaseType,
  subjectId?: BransSubjectId,
): string {
  if (type === "brans") {
    return `brans:${subjectId ?? ""}`;
  }
  return type;
}

export function parseDenemeKey(key: unknown): ParsedDenemeKey | null {
  if (typeof key !== "string") return null;
  if (key === "tyt" || key === "ayt") {
    return { type: key, bransSubjectId: null };
  }
  if (key.startsWith("brans:")) {
    const rawId = key.slice("brans:".length);
    const subjectId = canonicalBransSubjectId(rawId);
    if (!subjectId) return null;
    return { type: "brans", bransSubjectId: subjectId };
  }
  return null;
}

export function isValidDenemeKey(key: unknown): boolean {
  return parseDenemeKey(key) !== null;
}

export function getDenemeLabel(key: unknown): string | null {
  const parsed = parseDenemeKey(key);
  if (parsed === null) return null;
  if (parsed.type === "brans") {
    const subject = bransSubjects.find((s) => s.id === parsed.bransSubjectId);
    if (!subject) return null;
    return `${subject.name} Branş Denemesi`;
  }
  return parsed.type === "tyt" ? "TYT Denemesi" : "AYT Denemesi";
}

export const DENEME_RULES = {
  tyt: {
    totalQuestions: 120,
    minSolved: 1,
  },
  ayt: {
    maxSolved: 160,
    minSolved: 1,
  },
  brans: {
    maxSolved: 120,
    minSolved: 1,
  },
} as const;

export const MAX_DAY_ATTEMPTS = 10;
export const MAX_WEEK_TARGET_COUNT = 14;
export const MIN_WEEK_TARGET_COUNT = 1;
export const MAX_DENEME_TARGET_ROWS = 10;

export interface DenemeCounts {
  correct: number;
  wrong: number;
  blank?: number;
}

export function resolveTytBlank(correct: number, wrong: number): number {
  return DENEME_RULES.tyt.totalQuestions - correct - wrong;
}

export function validateDenemeCounts(
  denemeKey: string,
  counts: DenemeCounts,
): string | null {
  const parsed = parseDenemeKey(denemeKey);
  if (parsed === null) {
    return "Geçersiz deneme türü.";
  }

  const { correct, wrong, blank } = counts;
  for (const [name, value] of [
    ["Doğru", correct],
    ["Yanlış", wrong],
  ] as const) {
    if (!Number.isInteger(value) || value < 0 || value > MAX_COUNT) {
      return `${name} değeri 0 ile ${MAX_COUNT} arasında tam sayı olmalı.`;
    }
  }

  if (parsed.type === "tyt") {
    if (correct + wrong > DENEME_RULES.tyt.totalQuestions) {
      return `TYT denemesinde Doğru + Yanlış en fazla ${DENEME_RULES.tyt.totalQuestions} olabilir.`;
    }
    if (correct + wrong < DENEME_RULES.tyt.minSolved) {
      return "Deneme toplamı en az 1 soru olmalı.";
    }
    return null;
  }

  if (
    blank === undefined ||
    !Number.isInteger(blank) ||
    blank < 0 ||
    blank > MAX_COUNT
  ) {
    return `Boş değeri 0 ile ${MAX_COUNT} arasında tam sayı olmalı.`;
  }

  const rules = parsed.type === "ayt" ? DENEME_RULES.ayt : DENEME_RULES.brans;
  const solved = correct + wrong + blank;
  if (solved < rules.minSolved) {
    return "Deneme toplamı en az 1 soru olmalı.";
  }
  if (solved > rules.maxSolved) {
    return parsed.type === "ayt"
      ? `AYT denemesinde Doğru + Yanlış + Boş en fazla ${rules.maxSolved} olabilir.`
      : `Branş denemesinde Doğru + Yanlış + Boş en fazla ${rules.maxSolved} olabilir.`;
  }
  return null;
}

export const denemeAttemptSchema = z
  .object({
    denemeKey: z
      .string()
      .refine(isValidDenemeKey, "Geçersiz deneme türü."),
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
      .max(MAX_COUNT, `Boş en fazla ${MAX_COUNT} olabilir.`)
      .optional(),
  })
  .superRefine(
    (
      row: { denemeKey: string; correct: number; wrong: number; blank?: number },
      ctx,
    ) => {
      const message = validateDenemeCounts(row.denemeKey, row);
      if (message !== null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message,
        });
      }
    },
  );

export type DenemeAttemptInput = z.infer<typeof denemeAttemptSchema>;

export const denemeTargetRowSchema = z.object({
  denemeKey: z
    .string()
    .refine(isValidDenemeKey, "Geçersiz deneme türü."),
  targetCount: z
    .number()
    .int("Adet tam sayı olmalı.")
    .min(MIN_WEEK_TARGET_COUNT, `Adet en az ${MIN_WEEK_TARGET_COUNT} olmalı.`)
    .max(
      MAX_WEEK_TARGET_COUNT,
      `Adet en fazla ${MAX_WEEK_TARGET_COUNT} olabilir.`,
    ),
});

export type DenemeTargetRow = z.infer<typeof denemeTargetRowSchema>;

export function mergeDenemeTargetRows(
  rows: DenemeTargetRow[],
): { rows: DenemeTargetRow[]; error: string | null } {
  const merged = new Map<string, number>();
  for (const row of rows) {
    const denemeKey = canonicalDenemeKey(row.denemeKey) ?? row.denemeKey;
    const total = (merged.get(denemeKey) ?? 0) + row.targetCount;
    if (total > MAX_WEEK_TARGET_COUNT) {
      return {
        rows: [],
        error: `Aynı deneme türünün toplam adedi en fazla ${MAX_WEEK_TARGET_COUNT} olabilir.`,
      };
    }
    merged.set(denemeKey, total);
  }
  return {
    rows: [...merged.entries()].map(([denemeKey, targetCount]) => ({
      denemeKey,
      targetCount,
    })),
    error: null,
  };
}

export interface DenemeTargetLike {
  denemeKey: string;
  targetCount: number;
}

export interface DenemeAttemptLike {
  date: string;
  denemeKey: string;
}

export interface DenemeProgressRow {
  denemeKey: string;
  targetCount: number;
  solvedCount: number;
  reached: boolean;
}

export function computeDenemeProgress(
  weekStart: string,
  targets: DenemeTargetLike[],
  attempts: DenemeAttemptLike[],
): DenemeProgressRow[] {
  const weekEnd = addDaysISO(weekStart, 6);

  // Eski (`brans:fizik`) ve yeni (`brans:ayt-fizik`) kayıtlar aynı kalemde
  // birleşsin diye hedef ve denemeler kanonik anahtarla eşleştirilir.
  const targetCounts = new Map<string, number>();
  for (const target of targets) {
    const denemeKey = canonicalDenemeKey(target.denemeKey) ?? target.denemeKey;
    targetCounts.set(
      denemeKey,
      (targetCounts.get(denemeKey) ?? 0) + target.targetCount,
    );
  }

  const solvedCounts = new Map<string, number>();
  for (const attempt of attempts) {
    if (attempt.date < weekStart || attempt.date > weekEnd) continue;
    const denemeKey = canonicalDenemeKey(attempt.denemeKey) ?? attempt.denemeKey;
    solvedCounts.set(denemeKey, (solvedCounts.get(denemeKey) ?? 0) + 1);
  }

  return [...targetCounts.entries()].map(([denemeKey, targetCount]) => {
    const solvedCount = solvedCounts.get(denemeKey) ?? 0;
    return {
      denemeKey,
      targetCount,
      solvedCount,
      reached: solvedCount >= targetCount,
    };
  });
}
