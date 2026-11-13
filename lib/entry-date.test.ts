import { describe, expect, it } from "vitest";
import {
  ELEVEN_ENTRY_DATE_MESSAGE,
  NON_ELEVEN_ENTRY_DATE_MESSAGE,
  formatEntryDateLabel,
  getEntryDateRange,
  isElevenGradeStudent,
  resolveEntryDate,
} from "./entry-date";

const NOW = new Date("2026-11-12T09:00:00Z");

describe("isElevenGradeStudent", () => {
  it("gradeLevel 11 veya 12 için doğru sonuç verir", () => {
    expect(isElevenGradeStudent({ gradeLevel: 11 })).toBe(true);
    expect(isElevenGradeStudent({ gradeLevel: 12 })).toBe(false);
  });

  it("string ve className alanlarını da dikkate alır", () => {
    expect(isElevenGradeStudent({ gradeLevel: "11" })).toBe(true);
    expect(isElevenGradeStudent({ grade: 11 })).toBe(true);
    expect(isElevenGradeStudent({ grade: "11-A" })).toBe(true);
    expect(isElevenGradeStudent({ className: "11/B" })).toBe(true);
    expect(isElevenGradeStudent({ className: "12/A" })).toBe(false);
  });

  it("boş veya geçersiz değerlerde false döner", () => {
    expect(isElevenGradeStudent(null)).toBe(false);
    expect(isElevenGradeStudent(undefined)).toBe(false);
    expect(isElevenGradeStudent({})).toBe(false);
    expect(isElevenGradeStudent({ gradeLevel: 0 })).toBe(false);
  });
});

describe("getEntryDateRange", () => {
  it("Türkiye saatine göre bugün ve dünü hesaplar", () => {
    expect(getEntryDateRange(NOW)).toEqual({
      today: "2026-11-12",
      yesterday: "2026-11-11",
    });
  });

  it("ay başında dünü önceki aya taşır", () => {
    expect(getEntryDateRange(new Date("2026-12-01T09:00:00Z"))).toEqual({
      today: "2026-12-01",
      yesterday: "2026-11-30",
    });
  });
});

describe("resolveEntryDate", () => {
  it("tarih verilmezse bugünü döndürür", () => {
    expect(
      resolveEntryDate({ isElevenGrade: true, now: NOW }),
    ).toEqual({ ok: true, date: "2026-11-12", isYesterday: false });
  });

  it("11. sınıf bugün ve dünü seçebilir", () => {
    expect(
      resolveEntryDate({
        requestedDate: "2026-11-11",
        isElevenGrade: true,
        now: NOW,
      }),
    ).toEqual({ ok: true, date: "2026-11-11", isYesterday: true });
    expect(
      resolveEntryDate({
        requestedDate: "2026-11-12",
        isElevenGrade: true,
        now: NOW,
      }),
    ).toEqual({ ok: true, date: "2026-11-12", isYesterday: false });
  });

  it("11. sınıf iki günden daha eski tarihe veri giremez", () => {
    expect(
      resolveEntryDate({
        requestedDate: "2026-11-10",
        isElevenGrade: true,
        now: NOW,
      }),
    ).toEqual({ ok: false, message: ELEVEN_ENTRY_DATE_MESSAGE });
  });

  it("12. sınıf yalnızca bugünü seçebilir", () => {
    expect(
      resolveEntryDate({
        requestedDate: "2026-11-12",
        isElevenGrade: false,
        now: NOW,
      }),
    ).toEqual({ ok: true, date: "2026-11-12", isYesterday: false });
    expect(
      resolveEntryDate({
        requestedDate: "2026-11-11",
        isElevenGrade: false,
        now: NOW,
      }),
    ).toEqual({ ok: false, message: NON_ELEVEN_ENTRY_DATE_MESSAGE });
  });

  it("geçersiz tarih biçimini reddeder", () => {
    expect(
      resolveEntryDate({
        requestedDate: "2026-11-32",
        isElevenGrade: true,
        now: NOW,
      }),
    ).toEqual({ ok: false, message: "Geçersiz tarih." });
  });
});

describe("formatEntryDateLabel", () => {
  it("Türkçe kısa tarih etiketi üretir", () => {
    expect(formatEntryDateLabel("2026-11-11")).toBe("11 Kasım");
  });
});
