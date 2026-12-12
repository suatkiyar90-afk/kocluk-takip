"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import type { MockExamRecord } from "@/app/actions/mock-exam-actions";
import { MockExamHistory } from "@/components/exams/mock-exam-history";
import { ChartSkeleton } from "@/components/charts/chart-ui";

const ExamCharts = dynamic(() => import("@/components/charts/exam-charts"), {
  ssr: false,
  loading: () => <ChartSkeleton />,
});

const AytExamTrend = dynamic(() => import("@/components/charts/ayt-exam-trend"), {
  ssr: false,
  loading: () => <ChartSkeleton />,
});

type ExamKind = "TYT" | "AYT";

type AytField = "say" | "ea" | "soz";

const AYT_FIELD_INFO: Record<AytField, { label: string; netKey: "sayNet" | "eaNet" | "sozNet" }> = {
  say: { label: "SAY", netKey: "sayNet" },
  ea: { label: "EA", netKey: "eaNet" },
  soz: { label: "SÖZ", netKey: "sozNet" },
};

function studyFieldToAyt(value: string | null | undefined): AytField {
  if (value === "EA") return "ea";
  if (value === "SOZ") return "soz";
  return "say";
}

export function MockExamSection({
  records,
  studyField,
}: {
  records: MockExamRecord[];
  studyField?: string | null;
}) {
  const [kind, setKind] = useState<ExamKind>(() =>
    records.some((record) => record.examType === "TYT") ? "TYT" : "AYT",
  );

  const tytRecords = useMemo(
    () => records.filter((record) => record.examType === "TYT"),
    [records],
  );
  const aytRecords = useMemo(
    () => records.filter((record) => record.examType === "AYT"),
    [records],
  );

  const aytField = studyFieldToAyt(studyField);
  const fieldInfo = AYT_FIELD_INFO[aytField];
  const aytPoints = useMemo(
    () =>
      [...aytRecords].reverse().map((record) => ({
        date: record.examDate,
        net: record.aytGroupNets?.[fieldInfo.netKey] ?? 0,
        score: record.aytScores?.[aytField]?.score ?? null,
      })),
    [aytRecords, fieldInfo.netKey, aytField],
  );

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Deneme türü"
        className="grid grid-cols-2 gap-1 rounded-2xl border border-gray-200 bg-gray-100 p-1"
      >
        {(
          [
            { id: "TYT", label: "TYT Denemeleri", count: tytRecords.length },
            { id: "AYT", label: "AYT Denemeleri", count: aytRecords.length },
          ] as const
        ).map((item) => {
          const active = kind === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setKind(item.id)}
              className={`touch-manipulation rounded-xl px-3 py-2 text-sm font-bold transition ${
                active
                  ? "bg-white text-indigo-700 shadow-sm"
                  : "text-gray-500 hover:text-gray-700"
              }`}
            >
              {item.label}
              <span
                className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  active ? "bg-indigo-50 text-indigo-600" : "bg-gray-200 text-gray-500"
                }`}
              >
                {item.count}
              </span>
            </button>
          );
        })}
      </div>

      {kind === "TYT" ? (
        <>
          {tytRecords.length > 0 ? <ExamCharts records={tytRecords} /> : null}
          <MockExamHistory records={tytRecords} />
        </>
      ) : (
        <>
          <div className="rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
            <p className="px-1 text-xs font-semibold text-gray-500">
              {fieldInfo.label} Net Gelişimi
            </p>
            <div className="mt-2 h-56">
              <AytExamTrend points={aytPoints} fieldLabel={fieldInfo.label} />
            </div>
          </div>
          <MockExamHistory records={aytRecords} studyField={studyField} />
        </>
      )}
    </div>
  );
}
