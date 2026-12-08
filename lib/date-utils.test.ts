import { describe, expect, it } from "vitest";
import {
  YKS_DATE,
  YKS_SOON_THRESHOLD_WEEKS,
  formatYKSDate,
  getWeeksToYKS,
  isYKSSoon,
} from "./date-utils";

describe("YKS 2027 tarih yardımcıları", () => {
  it("sınav tarihini 19 Haziran 2027 olarak sabitler", () => {
    expect(YKS_DATE.toISOString().slice(0, 10)).toBe("2027-06-19");
    expect(formatYKSDate()).toBe("19 Haziran 2027");
  });

  it("kalan tam hafta sayısını hesaplar", () => {
    // 4 Aralık 2026 -> 19 Haziran 2027: 197 gün = 28 tam hafta.
    expect(getWeeksToYKS(new Date("2026-12-04T09:00:00Z"))).toBe(28);
    // 19 Haziran 2027 sınav günü: 0 hafta.
    expect(getWeeksToYKS(new Date("2027-06-19T09:00:00Z"))).toBe(0);
    // Sınav geçtikten sonra negatif değer dönmez.
    expect(getWeeksToYKS(new Date("2027-08-01T09:00:00Z"))).toBe(0);
  });

  it("20 hafta eşiğini doğru uygular", () => {
    expect(YKS_SOON_THRESHOLD_WEEKS).toBe(20);
    expect(isYKSSoon(new Date("2026-12-04T09:00:00Z"))).toBe(false);
    expect(isYKSSoon(new Date("2027-03-01T09:00:00Z"))).toBe(true);
  });

  it("Türkiye saati gece yarısı sınırını dikkate alır", () => {
    // UTC 21:00 = Türkiye'de ertesi gün.
    expect(getWeeksToYKS(new Date("2026-12-04T20:59:00Z"))).toBe(28);
    expect(getWeeksToYKS(new Date("2026-12-04T21:00:00Z"))).toBe(28);
  });
});
