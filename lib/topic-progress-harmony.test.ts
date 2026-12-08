import { describe, expect, it } from "vitest";
import { evaluateTopicHistory } from "@/lib/topic-progress-harmony";
import type { WeeklyTopicProgressEntry } from "@/lib/weekly-topic-progress";
import { addDaysISO } from "@/lib/week-utils";

const REFERENCE = "2026-03-02";

function entry(
  overrides: Partial<WeeklyTopicProgressEntry> &
    Pick<WeeklyTopicProgressEntry, "weekStart">,
): WeeklyTopicProgressEntry {
  return {
    examType: "TYT",
    subjectName: "Matematik",
    topicName: "Temel Kavramlar",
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

describe("evaluateTopicHistory", () => {
  it("geçmişi olmayan konu yeni konu rozeti alır", () => {
    const signal = evaluateTopicHistory({
      entries: [],
      referenceWeekStart: REFERENCE,
    });
    expect(signal.weeksAgo).toBeNull();
    expect(signal.scoreDelta).toBe(0);
    expect(signal.recentlyCompleted).toBe(false);
    expect(signal.needsReinforcement).toBe(false);
    expect(signal.badges).toEqual(["🆕 Yeni Konu (Sıradaki)"]);
  });

  it("son haftalarda başarıyla tamamlanan konu -65 soğumaya girer", () => {
    const signal = evaluateTopicHistory({
      entries: [
        entry({
          weekStart: addDaysISO(REFERENCE, -7),
          plannedSlots: 2,
          completedSlots: 2,
          solvedQuestions: 60,
          correctCount: 51,
          wrongCount: 9,
          accuracyRate: 85,
          progressStatus: "completed",
        }),
      ],
      referenceWeekStart: REFERENCE,
    });
    expect(signal.weeksAgo).toBe(1);
    expect(signal.scoreDelta).toBe(-65);
    expect(signal.recentlyCompleted).toBe(true);
    expect(signal.badges[0]).toBe("✅ 1 Hafta Önce Çalışıldı (60 Soru • %85)");
  });

  it("geçen hafta yarım kalan konu +35 pekiştirme alır", () => {
    const signal = evaluateTopicHistory({
      entries: [
        entry({
          weekStart: addDaysISO(REFERENCE, -7),
          plannedSlots: 3,
          completedSlots: 1,
          solvedQuestions: 20,
          correctCount: 17,
          wrongCount: 3,
          accuracyRate: 85,
        }),
      ],
      referenceWeekStart: REFERENCE,
    });
    expect(signal.needsReinforcement).toBe(true);
    expect(signal.scoreDelta).toBe(35);
    expect(signal.recentlyCompleted).toBe(false);
    expect(signal.badges).toContain("⚠️ Geçen Hafta Yarım Kaldı / Pekiştirme");
  });

  it("geçen hafta doğruluk %60 altındaysa pekiştirme alır", () => {
    const signal = evaluateTopicHistory({
      entries: [
        entry({
          weekStart: addDaysISO(REFERENCE, -7),
          plannedSlots: 2,
          completedSlots: 2,
          solvedQuestions: 40,
          correctCount: 20,
          wrongCount: 20,
          accuracyRate: 50,
          progressStatus: "needs_reinforcement",
        }),
      ],
      referenceWeekStart: REFERENCE,
    });
    expect(signal.needsReinforcement).toBe(true);
    expect(signal.scoreDelta).toBe(35);
    expect(signal.recentlyCompleted).toBe(false);
  });

  it("3+ hafta önce çalışılıp analizde öncelikli konu +15 tekrar bonusu alır", () => {
    const signal = evaluateTopicHistory({
      entries: [
        entry({
          weekStart: addDaysISO(REFERENCE, -28),
          plannedSlots: 2,
          completedSlots: 2,
          solvedQuestions: 100,
          correctCount: 80,
          wrongCount: 20,
          accuracyRate: 80,
          progressStatus: "completed",
        }),
      ],
      referenceWeekStart: REFERENCE,
      analysis: {
        priorityLevel: 1,
        priorityOrder: 1,
        lostPoints: 4.8,
        isPriority: true,
      },
    });
    expect(signal.weeksAgo).toBe(4);
    expect(signal.spacedRepetition).toBe(true);
    expect(signal.scoreDelta).toBe(15);
    expect(signal.badges).toContain("📊 Aylık Analiz #1 (4,8 KP)");
    expect(signal.badges).toContain("🔁 Aralıklı Tekrar (4 Hafta Önce)");
    expect(signal.analysisRank).toBe(1);
    expect(signal.analysisLostPoints).toBe(4.8);
  });

  it("son 2 haftada çalışılan konu tekrar bonusu almaz", () => {
    const signal = evaluateTopicHistory({
      entries: [
        entry({
          weekStart: addDaysISO(REFERENCE, -7),
          plannedSlots: 2,
          completedSlots: 2,
          solvedQuestions: 100,
          correctCount: 80,
          wrongCount: 20,
          accuracyRate: 80,
          progressStatus: "completed",
        }),
      ],
      referenceWeekStart: REFERENCE,
      analysis: {
        priorityLevel: 1,
        priorityOrder: 1,
        lostPoints: 6,
        isPriority: true,
      },
    });
    expect(signal.spacedRepetition).toBe(false);
    expect(signal.scoreDelta).toBe(-65);
  });
});
