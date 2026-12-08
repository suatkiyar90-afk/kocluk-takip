import { todayInIstanbul } from "@/lib/week-utils";

/** YKS 2027 sınav tarihi (19-20 Haziran 2027). */
export const YKS_DATE = new Date("2027-06-19");

/** YKS'ye bu kadar haftadan az kaldıysa "sınav modu" ağırlıklandırması uygulanır. */
export const YKS_SOON_THRESHOLD_WEEKS = 20;

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;

function utcDayStamp(year: number, month: number, day: number): number {
  return Date.UTC(year, month - 1, day);
}

/**
 * Türkiye saatine göre bugünden YKS 2027'ye kalan tam hafta sayısını döndürür.
 * Sınav geçmişse 0 döner. Varsayılan olarak `now` parametresi testlerde
 * sabitlenebilir.
 */
export function getWeeksToYKS(now: Date = new Date()): number {
  const today = todayInIstanbul(now);
  const [year, month, day] = today.split("-").map(Number);
  if (!year || !month || !day) return 0;
  const remainingDays = Math.floor(
    (YKS_DATE.getTime() - utcDayStamp(year, month, day)) / DAY_MS,
  );
  if (remainingDays <= 0) return 0;
  return Math.floor(remainingDays / 7);
}

/** YKS'ye kalan hafta sayısı eşiğin altında mı? */
export function isYKSSoon(
  now: Date = new Date(),
  thresholdWeeks: number = YKS_SOON_THRESHOLD_WEEKS,
): boolean {
  return getWeeksToYKS(now) < thresholdWeeks;
}

/** Rozet ve PDF başlıkları için "19 Haziran 2027" biçiminde etiket. */
export function formatYKSDate(): string {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(YKS_DATE);
}

export { WEEK_MS };
