import { addDaysISO, isValidISODate, todayInIstanbul } from "@/lib/week-utils";

/** Sınıf tespitinde kullanılan kullanıcı alanları. */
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
 * Öğrencinin 11. sınıf olup olmadığını tespit eder.
 *
 * @deprecated Dün telafi girişi artık tüm sınıf düzeylerinde geçerlidir.
 * Yeni kodda tarih doğrulaması için {@link resolveEntryDate} kullanın.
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

export const ENTRY_DATE_RANGE_MESSAGE =
  "Yalnızca bugün veya dün için veri girebilirsiniz.";

/** Eski adıyla uyumluluk için korunur. */
export const ELEVEN_ENTRY_DATE_MESSAGE = ENTRY_DATE_RANGE_MESSAGE;
/** Eski adıyla uyumluluk için korunur. */
export const NON_ELEVEN_ENTRY_DATE_MESSAGE = ENTRY_DATE_RANGE_MESSAGE;

export type EntryDateResolution =
  | { ok: true; date: string; isYesterday: boolean }
  | { ok: false; message: string };

/**
 * İstenen giriş tarihini doğrular.
 * 11. sınıf, 12. sınıf ve mezun öğrenciler bugün veya dün için giriş yapabilir;
 * iki gün ve daha eski tarihlere izin verilmez.
 */
export function resolveEntryDate(input: {
  requestedDate?: string | null;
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

  if (requested !== today && requested !== yesterday) {
    return { ok: false, message: ENTRY_DATE_RANGE_MESSAGE };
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
