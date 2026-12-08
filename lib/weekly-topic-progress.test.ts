import { describe, expect, it } from "vitest";
import {
  computeAccuracyRate,
  deriveWeeklyProgressStatus,
  indexWeeklyTopicProgress,
  lookupWeeklyTopicProgress,
  weeklyProgressTopicKey,
  weeklySubjectTopicKey,
  weeksBetweenWeekStarts,
  type WeeklyTopicProgressEntry,
} from "@/lib/weekly-topic-progress";

describe("computeAccuracyRate", () => {
  it("doğru / (doğru + yanlış) yüzdesini hesaplar", () => {
    expect(computeAccuracyRate(51, 9)).toBe(85);
    expect(computeAccuracyRate(2, 3)).toBe(40);
  });

  it("cevaplanan soru yoksa 0 döner", () => {
    expect(computeAccuracyRate(0, 0)).toBe(0);
  });

  it("boş soruları doğruluk hesabına katmaz", () => {
    expect(computeAccuracyRate(3, 1)).toBe(75);
  });
});

describe("deriveWeeklyProgressStatus", () => {
  const base = {
    plannedSlots: 0,
    completedSlots: 0,
    solvedQuestions: 0,
    correctCount: 0,
    wrongCount: 0,
    isPastWeek: false,
  };

  it("doğruluk %60 altındaysa pekiştirme ister", () => {
    expect(
      deriveWeeklyProgressStatus({
        ...base,
        solvedQuestions: 50,
        correctCount: 20,
        wrongCount: 30,
      }),
    ).toBe("needs_reinforcement");
  });

  it("plan yarım kaldıysa geçmiş haftada pekiştirme, bu haftada devam ediyor", () => {
    expect(
      deriveWeeklyProgressStatus({
        ...base,
        plannedSlots: 3,
        completedSlots: 1,
        isPastWeek: true,
      }),
    ).toBe("needs_reinforcement");
    expect(
      deriveWeeklyProgressStatus({
        ...base,
        plannedSlots: 3,
        completedSlots: 1,
        isPastWeek: false,
      }),
    ).toBe("in_progress");
  });

  it("plan tamamlandıysa completed döner", () => {
    expect(
      deriveWeeklyProgressStatus({
        ...base,
        plannedSlots: 2,
        completedSlots: 2,
      }),
    ).toBe("completed");
  });

  it("plansız 40+ soru ve %75+ doğruluk completed sayılır", () => {
    expect(
      deriveWeeklyProgressStatus({
        ...base,
        solvedQuestions: 45,
        correctCount: 36,
        wrongCount: 9,
      }),
    ).toBe("completed");
    expect(
      deriveWeeklyProgressStatus({
        ...base,
        solvedQuestions: 45,
        correctCount: 30,
        wrongCount: 15,
      }),
    ).toBe("in_progress");
  });
});

describe("weeksBetweenWeekStarts", () => {
  it("hafta farkını hesaplar", () => {
    expect(weeksBetweenWeekStarts("2026-01-05", "2026-01-19")).toBe(2);
    expect(weeksBetweenWeekStarts("2026-01-05", "2026-01-05")).toBe(0);
  });

  it("geçmiş referanslarda negatif yerine 0 döner", () => {
    expect(weeksBetweenWeekStarts("2026-01-19", "2026-01-05")).toBe(0);
  });
});

describe("weeklyProgressTopicKey", () => {
  it("ders ve konu adını Türkçe küçük harfe çevirir", () => {
    expect(weeklyProgressTopicKey("TYT", "Matematik", "Temel Kavramlar")).toBe(
      "TYT|matematik|temel kavramlar",
    );
  });

  it("sınav türü hariç anahtar üretir", () => {
    expect(weeklySubjectTopicKey("Fizik", "İş, Güç ve Enerji")).toBe(
      "fizik|iş, güç ve enerji",
    );
  });
});

describe("indexWeeklyTopicProgress / lookupWeeklyTopicProgress", () => {
  function entry(
    overrides: Partial<WeeklyTopicProgressEntry>,
  ): WeeklyTopicProgressEntry {
    return {
      weekStart: "2026-02-02",
      examType: "TYT",
      subjectName: "Fizik",
      topicName: "İş, Güç ve Enerji",
      plannedSlots: 0,
      completedSlots: 0,
      solvedQuestions: 0,
      correctCount: 0,
      wrongCount: 0,
      accuracyRate: 0,
      progressStatus: "in_progress",
      source: "stored",
      ...overrides,
    };
  }

  it("sınav türüne özel kaydı önceliklendirir", () => {
    const tyt = entry({ examType: "TYT" });
    const ayt = entry({ examType: "AYT" });
    const index = indexWeeklyTopicProgress([tyt, ayt]);
    expect(
      lookupWeeklyTopicProgress(index, "TYT", "Fizik", "İş, Güç ve Enerji"),
    ).toEqual([tyt]);
    expect(
      lookupWeeklyTopicProgress(index, "AYT", "Fizik", "İş, Güç ve Enerji"),
    ).toEqual([ayt]);
  });

  it("TYT/AYT birleşen kayıtta diğer sınav türü için de bulur", () => {
    const merged = entry({ examType: "TYT", solvedQuestions: 40 });
    const index = indexWeeklyTopicProgress([merged]);
    expect(
      lookupWeeklyTopicProgress(index, "AYT", "Fizik", "İş, Güç ve Enerji"),
    ).toEqual([merged]);
  });

  it("geçmişi olmayan konu için boş liste döner", () => {
    const index = indexWeeklyTopicProgress([]);
    expect(
      lookupWeeklyTopicProgress(index, "TYT", "Matematik", "Türev"),
    ).toEqual([]);
  });
});
