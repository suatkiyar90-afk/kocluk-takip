"use client";

import { useState } from "react";
import type { MockExamRecord } from "@/app/actions/mock-exam-actions";
import type { AytSubjectCounts, AytSubjectKey } from "@/db/schema";

export type BranchKey =
  | "turkceNet"
  | "tarihNet"
  | "cografyaNet"
  | "felsefeNet"
  | "dinNet"
  | "matematikNet"
  | "geometriNet"
  | "fizikNet"
  | "kimyaNet"
  | "biyolojiNet";

export const MOCK_EXAM_BRANCHES: Array<{ key: BranchKey; label: string }> = [
  { key: "turkceNet", label: "Türkçe" },
  { key: "tarihNet", label: "Tarih" },
  { key: "cografyaNet", label: "Coğrafya" },
  { key: "felsefeNet", label: "Felsefe" },
  { key: "dinNet", label: "Din K." },
  { key: "matematikNet", label: "Matematik" },
  { key: "geometriNet", label: "Geometri" },
  { key: "fizikNet", label: "Fizik" },
  { key: "kimyaNet", label: "Kimya" },
  { key: "biyolojiNet", label: "Biyoloji" },
];

type AytField = "say" | "ea" | "soz";

const AYT_FIELDS: Array<{
  key: AytField;
  label: string;
  netKey: "sayNet" | "eaNet" | "sozNet";
}> = [
  { key: "say", label: "SAY", netKey: "sayNet" },
  { key: "ea", label: "EA", netKey: "eaNet" },
  { key: "soz", label: "SÖZ", netKey: "sozNet" },
];

const AYT_GROUPS: Array<{
  key: string;
  title: string;
  netKey: "matematik" | "fen" | "edebiyatSos1" | "sosyal2";
  subjects: AytSubjectKey[];
}> = [
  {
    key: "matematik",
    title: "AYT Matematik",
    netKey: "matematik",
    subjects: ["matematik", "geometri"],
  },
  {
    key: "fen",
    title: "AYT Fen Bilimleri",
    netKey: "fen",
    subjects: ["fizik", "kimya", "biyoloji"],
  },
  {
    key: "edebiyatSos1",
    title: "AYT Edebiyat-Sosyal 1",
    netKey: "edebiyatSos1",
    subjects: ["edebiyat", "tarih1", "cografya1"],
  },
  {
    key: "sosyal2",
    title: "AYT Sosyal Bilimler 2",
    netKey: "sosyal2",
    subjects: ["tarih2", "cografya2", "felsefe", "din"],
  },
];

const SUBJECT_LABELS: Record<AytSubjectKey, string> = {
  edebiyat: "Edebiyat",
  tarih1: "Tarih-1",
  cografya1: "Coğrafya-1",
  tarih2: "Tarih-2",
  cografya2: "Coğrafya-2",
  felsefe: "Felsefe",
  din: "Din K.",
  matematik: "Matematik",
  geometri: "Geometri",
  fizik: "Fizik",
  kimya: "Kimya",
  biyoloji: "Biyoloji",
};

function formatNet(n: number): string {
  return n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
}

function formatRank(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("tr-TR", { maximumFractionDigits: 0 });
}

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function subjectNet(counts: AytSubjectCounts | undefined): number {
  if (!counts) return 0;
  return Math.round((counts.d - counts.y / 4) * 100) / 100;
}

function normalizeAytField(value: string | null | undefined): AytField {
  if (value === "EA") return "ea";
  if (value === "SOZ") return "soz";
  return "say";
}

function AytSubjectRow({
  label,
  counts,
}: {
  label: string;
  counts: AytSubjectCounts | undefined;
}) {
  const empty = !counts || (counts.d === 0 && counts.y === 0 && counts.n === 0);
  return (
    <div
      className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 ring-1 ${
        empty
          ? "bg-gray-50 text-gray-400 ring-gray-100"
          : "bg-white text-gray-700 ring-gray-200"
      }`}
    >
      <span className="text-[11px] font-medium">{label}</span>
      <span className="shrink-0 text-[11px] font-bold tabular-nums">
        D{counts?.d ?? 0} · Y{counts?.y ?? 0} · B{counts?.n ?? 0}
        <span className="ml-1.5 text-indigo-600">{formatNet(subjectNet(counts))}</span>
      </span>
    </div>
  );
}

function AytExamCard({
  record,
  field,
  onFieldChange,
}: {
  record: MockExamRecord;
  field: AytField;
  onFieldChange: (field: AytField) => void;
}) {
  const [open, setOpen] = useState(false);
  const fieldMeta = AYT_FIELDS.find((item) => item.key === field) ?? AYT_FIELDS[0];
  const activeScore = record.aytScores?.[field];
  const activeNet = record.aytGroupNets?.[fieldMeta.netKey] ?? 0;
  const subjects = record.aytSubjects ?? {};
  const nets = record.aytGroupNets;

  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gray-50 touch-manipulation"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">
            {record.examName}
          </p>
          <p className="mt-0.5 text-xs text-gray-500">{formatDate(record.examDate)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="text-right">
            <p className="text-sm font-bold text-indigo-700">
              {fieldMeta.label} {formatNet(activeNet)} net
            </p>
            <p className="text-[11px] font-semibold text-gray-500">
              Puan:{" "}
              {activeScore?.score !== undefined ? formatNet(activeScore.score) : "—"}
            </p>
          </div>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
          >
            <path
              fillRule="evenodd"
              d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
              clipRule="evenodd"
            />
          </svg>
        </div>
      </button>

      {open ? (
        <div className="border-t border-gray-100 bg-gray-50/60 px-3 py-3">
          <div className="flex gap-1.5">
            {AYT_FIELDS.map((item) => {
              const active = field === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onFieldChange(item.key)}
                  className={`h-8 flex-1 rounded-lg text-[11px] font-bold transition touch-manipulation ${
                    active
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "border border-gray-200 bg-white text-gray-600"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="mt-2.5 rounded-xl border border-indigo-100 bg-white p-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                  {fieldMeta.label} Alan Neti
                </p>
                <p className="mt-0.5 text-xl font-extrabold text-indigo-700">
                  {formatNet(activeNet)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-400">
                  {fieldMeta.label} Puanı
                </p>
                <p className="mt-0.5 text-xl font-extrabold text-indigo-700">
                  {activeScore?.score !== undefined
                    ? formatNet(activeScore.score)
                    : "—"}
                </p>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {[
                { label: "Kurum", value: activeScore?.kurum },
                { label: "Genel", value: activeScore?.genel },
                { label: "ÖSYM26", value: activeScore?.osym26 },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-lg bg-indigo-50/70 px-2 py-1.5 text-center"
                >
                  <p className="text-[10px] font-semibold text-indigo-500">
                    {item.label}
                  </p>
                  <p className="text-sm font-bold text-indigo-800">
                    {formatRank(item.value)}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {[
                { label: "Şube", value: activeScore?.sube },
                { label: "Sınıf", value: activeScore?.sinif },
                { label: "ÖSYM24", value: activeScore?.osym24 },
                { label: "ÖSYM25", value: activeScore?.osym25 },
              ].map((item) => (
                <div key={item.label} className="text-center">
                  <p className="text-[9px] font-semibold text-gray-400">
                    {item.label}
                  </p>
                  <p className="text-[11px] font-bold text-gray-700">
                    {formatRank(item.value)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-2.5 grid gap-1.5 sm:grid-cols-2">
            {AYT_GROUPS.map((group) => {
              const groupNet = nets?.[group.netKey] ?? 0;
              const hasData = group.subjects.some((key) => {
                const counts = subjects[key];
                return counts && (counts.d > 0 || counts.y > 0 || counts.n > 0);
              });
              return (
                <div
                  key={group.key}
                  className={`rounded-xl border px-2.5 py-2 ${
                    hasData
                      ? "border-gray-200 bg-white"
                      : "border-gray-100 bg-gray-50/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p
                      className={`text-[11px] font-bold ${
                        hasData ? "text-gray-800" : "text-gray-400"
                      }`}
                    >
                      {group.title}
                    </p>
                    <span
                      className={`shrink-0 text-[11px] font-extrabold tabular-nums ${
                        hasData ? "text-indigo-700" : "text-gray-400"
                      }`}
                    >
                      {formatNet(groupNet)}
                    </span>
                  </div>
                  <div className="mt-1 space-y-1">
                    {group.subjects.map((key) => (
                      <AytSubjectRow
                        key={key}
                        label={SUBJECT_LABELS[key]}
                        counts={subjects[key]}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function TytExamCard({
  record,
  open,
  onToggle,
}: {
  record: MockExamRecord;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-gray-50 touch-manipulation"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-gray-900">
            {record.examName}
          </p>
          <p className="mt-0.5 text-xs text-gray-500">{formatDate(record.examDate)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <div className="text-right">
            <p className="text-sm font-bold text-indigo-700">
              {formatNet(record.toplamNet)}
            </p>
            <p className="text-[11px] font-semibold text-gray-500">
              TYT: {formatNet(record.tytPuani)}
            </p>
          </div>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className={`h-4 w-4 shrink-0 text-gray-400 transition-transform ${open ? "rotate-180" : ""}`}
          >
            <path
              fillRule="evenodd"
              d="M5.22 8.22a.75.75 0 0 1 1.06 0L10 11.94l3.72-3.72a.75.75 0 1 1 1.06 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L5.22 9.28a.75.75 0 0 1 0-1.06Z"
              clipRule="evenodd"
            />
          </svg>
        </div>
      </button>

      {open ? (
        <div className="grid grid-cols-2 gap-1.5 border-t border-gray-100 bg-gray-50/60 px-3 py-3">
          {MOCK_EXAM_BRANCHES.map((b) => (
            <div
              key={b.key}
              className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-gray-200"
            >
              <span className="text-[11px] font-medium text-gray-500">
                {b.label}
              </span>
              <span className="text-xs font-bold text-gray-900">
                {formatNet(record[b.key])}
              </span>
            </div>
          ))}
          <div className="col-span-2 flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-2.5 py-1.5 ring-1 ring-indigo-100">
            <span className="text-[11px] font-semibold text-indigo-600">Toplam</span>
            <span className="text-xs font-bold text-indigo-700">
              {formatNet(record.toplamNet)}
            </span>
          </div>
          <div className="col-span-2 flex items-center justify-between gap-2 rounded-lg bg-indigo-50 px-2.5 py-1.5 ring-1 ring-indigo-100">
            <span className="text-[11px] font-semibold text-indigo-600">
              TYT Puanı
            </span>
            <span className="text-xs font-bold text-indigo-700">
              {formatNet(record.tytPuani)}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function MockExamHistory({
  records,
  studyField,
}: {
  records: MockExamRecord[];
  studyField?: string | null;
}) {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [preferredField, setPreferredField] = useState<AytField>(() =>
    normalizeAytField(studyField),
  );
  const aytCount = records.filter((record) => record.examType === "AYT").length;
  const isAytOnly = records.length > 0 && aytCount === records.length;

  if (records.length === 0) {
    return (
      <div className="rounded-2xl border border-gray-200 bg-white p-4 text-sm font-medium text-gray-500 shadow-sm">
        Henüz yüklenmiş bir deneme sınavı sonucu yok.
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {records.map((record) => {
        if (record.examType === "AYT") {
          return (
            <AytExamCard
              key={record.id}
              record={record}
              field={preferredField}
              onFieldChange={setPreferredField}
            />
          );
        }
        return (
          <TytExamCard
            key={record.id}
            record={record}
            open={expandedId === record.id}
            onToggle={() =>
              setExpandedId((current) => (current === record.id ? null : record.id))
            }
          />
        );
      })}

      {isAytOnly ? (
        <p className="rounded-xl bg-indigo-50 px-3 py-2 text-[11px] font-medium text-indigo-700">
          AYT kartlarında alan seçicisini kullanarak SAY / EA / SÖZ net, puan ve
          sıralamalarını karşılaştırabilirsiniz.
        </p>
      ) : null}
    </div>
  );
}
