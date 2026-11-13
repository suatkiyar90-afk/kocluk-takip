import { addDaysISO, isValidISODate, todayInIstanbul } from "@/lib/week-utils";

/** 11. sınıf tespitinde kullanılan kullanıcı alanları. */
export interface GradeLikeUser {
  grade?: unknown;
  gradeLevel?: unknown;
  className?: unknown;
}

function toGradeNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const parsed = Number.parseInt(String(value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Öğrencinin 11. sınıf olup olmadığını kesin olarak tespit eder.
 * `gradeLevel`, `grade` veya `className` alanlarından herhangi biri 11 ise true döner.
 */
export function isElevenGradeStudent(
  user: GradeLikeUser | null | undefined,
): boolean {
  if (!user) return false;
  if (toGradeNumber(user.gradeLevel) === 11) return true;
  if (toGradeNumber(user.grade) === 11) return true;
  const className = String(user.className ?? user.grade ?? "").trim();
  return className.startsWith("11");
}

export interface EntryDateRange {
  /** Türkiye saatine göre bugün (YYYY-MM-DD). */
  today: string;
  /** Türkiye saatine göre dün (YYYY-MM-DD). */
  yesterday: string;
}

export function getEntryDateRange(now: Date = new Date()): EntryDateRange {
  const today = todayInIstanbul(now);
  return { today, yesterday: addDaysISO(today, -1) };
}

export const NON_ELEVEN_ENTRY_DATE_MESSAGE =
  "12. sınıf öğrencileri sadece bugünün verisini girebilir.";
export const ELEVEN_ENTRY_DATE_MESSAGE =
  "Yalnızca bugün veya dün için veri girebilirsiniz.";

export type EntryDateResolution =
  | { ok: true; date: string; isYesterday: boolean }
  | { ok: false; message: string };

/**
 * İstenen giriş tarihini öğrencinin sınıfına göre doğrular.
 * - 11. sınıf: bugün veya dün.
 * - Diğer sınıflar: yalnızca bugün.
 */
export function resolveEntryDate(input: {
  requestedDate?: string | null;
  isElevenGrade: boolean;
  now?: Date;
}): EntryDateResolution {
  const { today, yesterday } = getEntryDateRange(input.now);
  const requested = (input.requestedDate ?? "").trim();

  if (requested === "") {
    return { ok: true, date: today, isYesterday: false };
  }
  if (!isValidISODate(requested)) {
    return { ok: false, message: "Geçersiz tarih." };
  }

  if (!input.isElevenGrade) {
    if (requested !== today) {
      return { ok: false, message: NON_ELEVEN_ENTRY_DATE_MESSAGE };
    }
    return { ok: true, date: today, isYesterday: false };
  }

  if (requested !== today && requested !== yesterday) {
    return { ok: false, message: ELEVEN_ENTRY_DATE_MESSAGE };
  }
  return {
    ok: true,
    date: requested,
    isYesterday: requested === yesterday,
  };
}

/** Bildirim ve arayüz etiketleri için "11 Kasım" biçiminde tarih üretir. */
export function formatEntryDateLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return iso;
  return new Date(year, month - 1, day).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
  });
}
