import type { StudyPlanFormat, StudyPlanTaskType } from "@/db/schema";

export const DAY_LABELS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

export const DAY_LONG_LABELS = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
];

export const TASK_META: Record<
  StudyPlanTaskType,
  { label: string; icon: string; chip: string; tint: string; border: string }
> = {
  konu: {
    label: "Konu",
    icon: "📖",
    chip: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
    tint: "#eff6ff",
    border: "#bfdbfe",
  },
  soru: {
    label: "Soru",
    icon: "✍️",
    chip: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    tint: "#ecfdf5",
    border: "#a7f3d0",
  },
  tekrar: {
    label: "Tekrar",
    icon: "🔄",
    chip: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
    tint: "#fffbeb",
    border: "#fde68a",
  },
  rutin: {
    label: "Rutin",
    icon: "🎯",
    chip: "bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200",
    tint: "#eef2ff",
    border: "#c7d2fe",
  },
  deneme: {
    label: "Deneme",
    icon: "📝",
    chip: "bg-rose-50 text-rose-700 ring-1 ring-rose-200",
    tint: "#fff1f2",
    border: "#fecdd3",
  },
};

export function parseMinutes(value: string | undefined): number {
  if (!value) return 0;
  const [h, m] = value.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function formatMinutes(minutes: number): string {
  const normalized = ((minutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatWeekRange(mondayIso: string, days = 6): string {
  const [y, m, d] = mondayIso.split("-").map(Number);
  const start = new Date(y, (m || 1) - 1, d || 1);
  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + days,
  );
  const opts = { day: "numeric", month: "long" } as const;
  return `${start.toLocaleDateString("tr-TR", opts)} - ${end.toLocaleDateString(
    "tr-TR",
    opts,
  )}`;
}

export const PLAN_FORMAT_META: Record<
  StudyPlanFormat,
  { label: string; shortLabel: string; icon: string; description: string }
> = {
  hourly: {
    label: "Saatli Program",
    shortLabel: "Saatli",
    icon: "🕒",
    description: "Gün gün, saat saat etütler",
  },
  daily: {
    label: "Günlük Program (Saatsiz)",
    shortLabel: "Günlük",
    icon: "📅",
    description: "Güne atanır, saat yazılmaz",
  },
  weekly: {
    label: "Haftalık Program (Günsüz)",
    shortLabel: "Haftalık",
    icon: "🎯",
    description: "Tek toplam görev listesi",
  },
};

export const PLAN_FORMAT_OPTIONS = (
  Object.keys(PLAN_FORMAT_META) as StudyPlanFormat[]
).map((value) => ({ value, ...PLAN_FORMAT_META[value] }));

export type TytAytRatio = 100 | 70 | 50 | 30 | 0;

export interface TytAytRatioOption {
  value: TytAytRatio;
  label: string;
  tyt: number;
  ayt: number;
}

export const TYT_AYT_RATIO_OPTIONS: TytAytRatioOption[] = [
  { value: 100, label: "%100 TYT", tyt: 100, ayt: 0 },
  { value: 70, label: "%70 TYT - %30 AYT", tyt: 70, ayt: 30 },
  { value: 50, label: "%50 TYT - %50 AYT", tyt: 50, ayt: 50 },
  { value: 30, label: "%30 TYT - %70 AYT", tyt: 30, ayt: 70 },
  { value: 0, label: "%100 AYT", tyt: 0, ayt: 100 },
];

export const DEFAULT_TYT_AYT_RATIO: TytAytRatio = 50;

export function isTytAytRatio(value: unknown): value is TytAytRatio {
  return TYT_AYT_RATIO_OPTIONS.some((option) => option.value === value);
}

export function aytShareForRatio(ratio: TytAytRatio): number {
  return (100 - ratio) / 100;
}

export function tytAytRatioLabel(ratio: TytAytRatio): string {
  return (
    TYT_AYT_RATIO_OPTIONS.find((option) => option.value === ratio)?.label ??
    `%${ratio} TYT`
  );
}

/** Saat ve gün alanları opsiyonel olan plan etütlerini güvenli sıralar. */
export function comparePlanSlots(
  a: { dayIndex?: number; startTime?: string },
  b: { dayIndex?: number; startTime?: string },
): number {
  if (
    a.dayIndex !== undefined &&
    b.dayIndex !== undefined &&
    a.dayIndex !== b.dayIndex
  ) {
    return a.dayIndex - b.dayIndex;
  }
  if (a.startTime && b.startTime) {
    return parseMinutes(a.startTime) - parseMinutes(b.startTime);
  }
  return 0;
}
