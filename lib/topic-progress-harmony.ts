import type { WeeklyTopicProgressEntry } from "@/lib/weekly-topic-progress";
import { weeksBetweenWeekStarts } from "@/lib/weekly-topic-progress";

export interface TopicHistorySignal {
  /** En son çalışılan haftanın referans haftaya uzaklığı (0 = bu hafta). */
  weeksAgo: number | null;
  latest: WeeklyTopicProgressEntry | null;
  lastWeek: WeeklyTopicProgressEntry | null;
  /** Son 2 haftada başarıyla tamamlandı; öneri puanı soğumaya girer. */
  recentlyCompleted: boolean;
  /** Geçen hafta yarım kaldı veya doğruluk düşük; pekiştirme gerekir. */
  needsReinforcement: boolean;
  /** 3+ hafta önce çalışıldı ama aylık analizde hâlâ öncelikli. */
  spacedRepetition: boolean;
  /** Öneri puanına eklenecek toplam fark. */
  scoreDelta: number;
  badges: string[];
  analysisRank: number | null;
  analysisLostPoints: number | null;
}

export interface TopicHistoryAnalysisInput {
  priorityLevel: number | null;
  priorityOrder: number | null;
  lostPoints: number;
  isPriority: boolean;
}

function formatPercent(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function formatLostPoints(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

function studiedLabel(weeksAgo: number): string {
  if (weeksAgo <= 0) return "Bu Hafta";
  if (weeksAgo === 1) return "1 Hafta Önce";
  return `${weeksAgo} Hafta Önce`;
}

/**
 * Aylık deneme analizi ve haftalık konu gelişimini harmanlayarak bir konunun
 * öneri sinyalini üretir.
 *
 * - Son 2 haftada başarıyla tamamlanan konu: -65 soğuma
 * - Geçen hafta yarım kalan / doğruluğu %60 altında kalan konu: +35 pekiştirme
 * - 3+ hafta önce çalışılıp analizde hâlâ öncelikli olan konu: +15 aralıklı tekrar
 */
export function evaluateTopicHistory(input: {
  entries: WeeklyTopicProgressEntry[];
  referenceWeekStart: string;
  analysis?: TopicHistoryAnalysisInput | null;
}): TopicHistorySignal {
  const sorted = [...input.entries].sort((a, b) =>
    b.weekStart.localeCompare(a.weekStart),
  );
  const latest = sorted[0] ?? null;
  const weeksAgo = latest
    ? weeksBetweenWeekStarts(latest.weekStart, input.referenceWeekStart)
    : null;
  const lastWeek =
    sorted.find(
      (entry) =>
        weeksBetweenWeekStarts(entry.weekStart, input.referenceWeekStart) === 1,
    ) ?? null;

  const badges: string[] = [];
  let scoreDelta = 0;

  const analysisRank =
    input.analysis?.priorityOrder ?? input.analysis?.priorityLevel ?? null;
  const analysisLostPoints = input.analysis?.lostPoints ?? null;
  if (
    input.analysis &&
    (analysisRank !== null || input.analysis.isPriority)
  ) {
    const rankLabel = analysisRank ?? "—";
    badges.push(
      `📊 Aylık Analiz #${rankLabel} (${formatLostPoints(
        input.analysis.lostPoints,
      )} KP)`,
    );
  }

  const lastWeekUnfinished =
    lastWeek !== null &&
    lastWeek.plannedSlots > 0 &&
    lastWeek.completedSlots < lastWeek.plannedSlots;
  const lastWeekLowAccuracy =
    lastWeek !== null &&
    lastWeek.solvedQuestions > 0 &&
    lastWeek.accuracyRate > 0 &&
    lastWeek.accuracyRate < 60;
  const needsReinforcement = lastWeekUnfinished || lastWeekLowAccuracy;

  // Pekiştirme gereken konu soğumaya girmez; aksi halde yarım kalan konu
  // "tamamlandı" sayılıp öneri havuzundan düşerdi.
  const completedRecently =
    !needsReinforcement &&
    latest !== null &&
    weeksAgo !== null &&
    weeksAgo <= 1 &&
    latest.solvedQuestions > 0 &&
    (latest.completedSlots > 0 || latest.solvedQuestions >= 40) &&
    latest.accuracyRate >= 75;

  if (completedRecently && latest) {
    scoreDelta -= 65;
    badges.push(
      `✅ ${studiedLabel(weeksAgo ?? 0)} Çalışıldı (${latest.solvedQuestions} Soru • %${formatPercent(
        latest.accuracyRate,
      )})`,
    );
  } else if (latest) {
    badges.push(
      `📚 ${studiedLabel(weeksAgo ?? 0)} Çalışıldı (${latest.solvedQuestions} Soru • %${formatPercent(
        latest.accuracyRate,
      )})`,
    );
  } else {
    badges.push("🆕 Yeni Konu (Sıradaki)");
  }

  if (needsReinforcement) {
    scoreDelta += 35;
    badges.push("⚠️ Geçen Hafta Yarım Kaldı / Pekiştirme");
  }

  const spacedRepetition =
    latest !== null &&
    weeksAgo !== null &&
    weeksAgo >= 3 &&
    input.analysis !== undefined &&
    input.analysis !== null &&
    (input.analysis.priorityLevel === 1 ||
      input.analysis.lostPoints >= 4);

  if (spacedRepetition && weeksAgo !== null) {
    scoreDelta += 15;
    badges.push(`🔁 Aralıklı Tekrar (${weeksAgo} Hafta Önce)`);
  }

  return {
    weeksAgo,
    latest,
    lastWeek,
    recentlyCompleted:
      !needsReinforcement &&
      latest !== null &&
      weeksAgo !== null &&
      weeksAgo <= 2 &&
      latest.progressStatus === "completed",
    needsReinforcement,
    spacedRepetition,
    scoreDelta,
    badges,
    analysisRank,
    analysisLostPoints,
  };
}
