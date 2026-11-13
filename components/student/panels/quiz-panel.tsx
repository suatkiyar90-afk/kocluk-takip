"use client";

import { useEffect, useState } from "react";
import {
  getDailyEntryData,
  getPastEntryDays,
  type DailyEntryData,
  type PastDayPageData,
} from "@/app/actions/quiz-actions";
import { QuizEntryClient } from "@/components/student/quiz-entry-client";
import { addDaysISO, todayInIstanbul } from "@/lib/week-utils";
import { NotificationBanner } from "@/components/notifications/notification-banner";
import { PanelError, PanelSkeleton } from "@/components/student/panel-ui";
import { EntryWindowBanner } from "@/components/quiz-entry/entry-window-banner";
import { useEntryWindow } from "@/components/quiz-entry/use-entry-window";
import { MotivationSection } from "@/components/student/motivation-section";

interface QuizPanelProps {
  studentId: string;
}

function formatFullDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
  });
}

export function QuizPanel({ studentId }: QuizPanelProps) {
  const [today] = useState(() => todayInIstanbul());
  const yesterday = addDaysISO(today, -1);
  const [selectedDay, setSelectedDay] = useState<"today" | "yesterday">(
    "today",
  );
  const [reloadKey, setReloadKey] = useState(0);
  const [result, setResult] = useState<
    { success: true; data: DailyEntryData } | { success: false; message: string } | null
  >(null);
  const [pastData, setPastData] = useState<PastDayPageData | null>(null);
  const [pastError, setPastError] = useState<string | null>(null);
  const { status, entryWindow, alert, refresh } = useEntryWindow();

  const canEnterYesterday =
    status?.gradeLevel === 11 ||
    (result !== null && result.success && result.data.canEnterYesterday);
  const date = selectedDay === "yesterday" ? yesterday : today;

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setPastData(null);
    setPastError(null);
    void (async () => {
      const [daily, past] = await Promise.all([
        getDailyEntryData(date),
        getPastEntryDays(),
      ]);
      if (cancelled) return;
      setResult(daily);
      if (past.success === false) {
        setPastError(past.message);
      } else {
        setPastData(past.data);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [date, reloadKey]);

  const windowState = entryWindow?.state ?? status?.state ?? "before";
  const windowOpen = windowState === "open";
  const isYesterday = selectedDay === "yesterday";
  // Dün telafi girişi saat kısıtlamasına takılmaz.
  const effectiveWindowOpen = isYesterday ? true : windowOpen;

  function handleSaved() {
    setReloadKey((k) => k + 1);
    refresh();
  }

  return (
    <>
      <header className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Günlük Soru Girişi</h1>
        <p
          className="mt-1 text-sm font-semibold text-gray-600"
          suppressHydrationWarning
        >
          {isYesterday ? "Dün" : "Bugün"}: {formatFullDate(date)}
        </p>
        <p className="mt-1 text-sm text-gray-500">
          Sınav türü, ders ve konuyu seçip o gün çözdüğün soruları kaydet.
        </p>
      </header>

      {canEnterYesterday ? (
        <div className="mb-4">
          <div
            role="group"
            aria-label="Veri girişi günü"
            className="grid grid-cols-2 gap-1 rounded-2xl border border-gray-200 bg-gray-100 p-1"
          >
            <button
              type="button"
              aria-pressed={!isYesterday}
              onClick={() => setSelectedDay("today")}
              className={`touch-manipulation rounded-xl px-2 py-2 text-center transition ${
                !isYesterday
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              <span className="block text-sm font-bold">📅 Bugün</span>
              <span className="mt-0.5 block text-[10px] font-semibold opacity-80">
                {formatShortDate(today)}
              </span>
            </button>
            <button
              type="button"
              aria-pressed={isYesterday}
              onClick={() => setSelectedDay("yesterday")}
              className={`touch-manipulation rounded-xl px-2 py-2 text-center transition ${
                isYesterday
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              <span className="block text-sm font-bold">⏪ Dün</span>
              <span className="mt-0.5 block text-[10px] font-semibold leading-snug opacity-80">
                {formatShortDate(yesterday)} • 11. Sınıf Telafi Girişi
              </span>
            </button>
          </div>
          {isYesterday ? (
            <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold leading-snug text-amber-800">
              ℹ️ 11. sınıflara özel dün çözdüğünüz soruları da sisteme
              ekleyebilirsiniz.
            </p>
          ) : null}
        </div>
      ) : null}

      <NotificationBanner />

      {isYesterday ? null : (
        <EntryWindowBanner
          status={status}
          entryWindow={entryWindow}
          alert={alert}
        />
      )}

      <MotivationSection refreshKey={reloadKey} />

      {result === null ? (
        <PanelSkeleton rows={6} />
      ) : result.success === false ? (
        <PanelError message={result.message} />
      ) : (
        <QuizEntryClient
          key={date}
          studentId={studentId}
          date={date}
          entries={result.data.entries}
          attempts={result.data.attempts}
          initialPast={pastData}
          pastError={pastError}
          subjects={result.data.subjects}
          initialDailyNote={result.data.dailyNote}
          windowOpen={effectiveWindowOpen}
          isYesterday={isYesterday}
          streakMessage={
            isYesterday
              ? "Dünün verisi kaydedildi."
              : (status?.streakMessage ?? null)
          }
          onSaved={handleSaved}
        />
      )}
    </>
  );
}
