import { describe, expect, it } from "vitest";
import {
  PLAN_FORMAT_OPTIONS,
  TYT_AYT_RATIO_OPTIONS,
  aytShareForRatio,
  comparePlanSlots,
  isTytAytRatio,
  parseMinutes,
  tytAytRatioLabel,
} from "./study-plan-meta";

describe("plan formatı ve TYT/AYT ağırlığı yardımcıları", () => {
  it("üç plan formatını sunar", () => {
    expect(PLAN_FORMAT_OPTIONS.map((option) => option.value)).toEqual([
      "hourly",
      "daily",
      "weekly",
    ]);
  });

  it("TYT/AYT oran seçeneklerini doğru etiketler", () => {
    expect(TYT_AYT_RATIO_OPTIONS.map((option) => option.value)).toEqual([
      100, 70, 50, 30, 0,
    ]);
    expect(tytAytRatioLabel(100)).toBe("%100 TYT");
    expect(tytAytRatioLabel(70)).toBe("%70 TYT - %30 AYT");
    expect(tytAytRatioLabel(50)).toBe("%50 TYT - %50 AYT");
    expect(tytAytRatioLabel(30)).toBe("%30 TYT - %70 AYT");
    expect(tytAytRatioLabel(0)).toBe("%100 AYT");
  });

  it("AYT payını TYT yüzdesinden hesaplar", () => {
    expect(aytShareForRatio(100)).toBe(0);
    expect(aytShareForRatio(70)).toBeCloseTo(0.3);
    expect(aytShareForRatio(50)).toBe(0.5);
    expect(aytShareForRatio(30)).toBeCloseTo(0.7);
    expect(aytShareForRatio(0)).toBe(1);
  });

  it("yalnızca izin verilen oranları kabul eder", () => {
    expect(isTytAytRatio(100)).toBe(true);
    expect(isTytAytRatio(50)).toBe(true);
    expect(isTytAytRatio(0)).toBe(true);
    expect(isTytAytRatio(60)).toBe(false);
    expect(isTytAytRatio("50")).toBe(false);
  });

  it("eksik saatlerde çökmeden sıralar", () => {
    expect(parseMinutes(undefined)).toBe(0);
    const slots = [
      { dayIndex: 1, startTime: "10:00" },
      { dayIndex: 0, startTime: "18:00" },
      { dayIndex: 0, startTime: "09:00" },
    ];
    expect([...slots].sort(comparePlanSlots)).toEqual([
      slots[2],
      slots[1],
      slots[0],
    ]);
    const withMissing = [
      ...slots,
      { dayIndex: undefined, startTime: undefined },
    ];
    expect(() => [...withMissing].sort(comparePlanSlots)).not.toThrow();
  });
});
