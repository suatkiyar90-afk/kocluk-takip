import type {
  AytGroupNets,
  AytScoreEntry,
  AytScoreField,
  AytScores,
  AytSubjectCounts,
  AytSubjects,
} from "@/db/schema";
import {
  normalizeLabel,
  normalizeStudentNumber,
  toNumber,
  type CellValue,
  type ParseIssue,
  type SheetInput,
  type SheetMatrix,
} from "@/lib/exam-import/parse-tyt-results";

export type AytSubjectKey = keyof AytSubjects;

export interface AytImportRow {
  /** Okul numarası; yoksa boş string. */
  studentNumber: string;
  /** Excel'deki ad soyad. */
  studentName?: string;
  /** Eşleştirmede kullanılacak normalize anahtar. */
  matchKey: string;
  scores: AytScores;
  subjects: AytSubjects;
  groupNets: AytGroupNets;
}

export interface AytSheetSummary {
  name: string;
  scoreField: AytScoreField | null;
  headerRow: number;
  rowCount: number;
  warnings: ParseIssue[];
  errors: string[];
}

export interface ParsedAytWorkbook {
  format: string;
  sheets: AytSheetSummary[];
  rows: AytImportRow[];
  warnings: ParseIssue[];
  errors: string[];
}

interface ParsedAytSheet {
  sheetName: string;
  scoreField: AytScoreField | null;
  headerRow: number;
  rows: AytImportRow[];
  warnings: ParseIssue[];
  errors: string[];
}

type HeaderKind =
  | "d"
  | "y"
  | "n"
  | "net"
  | "number"
  | "name"
  | "dept"
  | "score"
  | "rank"
  | null;

type RankKey = "genel" | "kurum" | "sube" | "sinif" | "osym24" | "osym25" | "osym26";

interface HeaderInfo {
  kind: HeaderKind;
  scoreField?: AytScoreField;
  rankKey?: RankKey;
}

const SUBJECT_LABELS: Record<AytSubjectKey, string> = {
  edebiyat: "Edebiyat",
  tarih1: "Tarih-1",
  cografya1: "Coğrafya-1",
  tarih2: "Tarih-2",
  cografya2: "Coğrafya-2",
  felsefe: "Felsefe",
  din: "Din Kültürü",
  matematik: "Matematik",
  geometri: "Geometri",
  fizik: "Fizik",
  kimya: "Kimya",
  biyoloji: "Biyoloji",
};

export { SUBJECT_LABELS as AYT_SUBJECT_LABELS };

const SUBJECT_KEYS = Object.keys(SUBJECT_LABELS) as AytSubjectKey[];

const SCORE_FIELD_LABELS: Record<AytScoreField, string> = {
  say: "SAY",
  ea: "EA",
  soz: "SÖZ",
};

function cellText(row: SheetMatrix[number], index: number): string {
  const value = row?.[index];
  if (value === null || value === undefined) return "";
  return String(value).trim();
}

function classifyHeader(value: CellValue): HeaderInfo {
  const norm = normalizeLabel(value);
  if (!norm) return { kind: null };
  if (norm === "d") return { kind: "d" };
  if (norm === "y") return { kind: "y" };
  if (norm === "n") return { kind: "n" };
  if (norm === "net") return { kind: "net" };
  const compact = norm.replace(/\s+/g, "");
  // Sıra numarası ("NO", "SIRA") öğrenci numarası değildir. Yalnızca açıkça
  // öğrenci numarası olduğu belirtilen başlıklar kabul edilir.
  if (
    compact === "numara" ||
    compact === "numarasi" ||
    compact === "ogrencino" ||
    compact === "ogrencinumarasi" ||
    compact === "okulno" ||
    compact === "okulnumarasi"
  ) {
    return { kind: "number" };
  }
  if (norm === "ad ve soyad" || norm === "ad soyad" || norm.includes("soyad")) {
    return { kind: "name" };
  }
  if (norm === "?ube" || norm === "sube" || norm === "sinif sube") {
    return { kind: "dept" };
  }

  if (compact.includes("puan")) {
    if (compact.includes("say")) return { kind: "score", scoreField: "say" };
    if (compact.includes("ea")) return { kind: "score", scoreField: "ea" };
    if (compact.includes("soz")) return { kind: "score", scoreField: "soz" };
    return { kind: null };
  }

  // Sıralama başlıkları "GENEL", "GENEL SIRALAMA", "KURUM SIRALAMASI" gibi
  // farklı yazımlarla gelebilir; ekleri temizleyerek eşleştir.
  const rankCore = compact
    .replace(/siralamasi|siralama|sirasi|sira/g, "")
    .replace(/\s+/g, "");
  if (rankCore === "genel") return { kind: "rank", rankKey: "genel" };
  if (rankCore === "kurum") return { kind: "rank", rankKey: "kurum" };
  if (rankCore === "sube" || rankCore === "?ube") {
    return { kind: "rank", rankKey: "sube" };
  }
  if (rankCore === "sinif") return { kind: "rank", rankKey: "sinif" };

  const osymMatch = compact.match(/osym'?(\d{2,4})/);
  if (osymMatch) {
    const year = osymMatch[1].slice(-2);
    if (year === "24") return { kind: "rank", rankKey: "osym24" };
    if (year === "25") return { kind: "rank", rankKey: "osym25" };
    if (year === "26") return { kind: "rank", rankKey: "osym26" };
  }

  return { kind: null };
}

function isAytGroupLabel(value: CellValue): boolean {
  const norm = normalizeLabel(value);
  return norm.startsWith("ayt") || norm.includes("ayt ");
}

function isGroup2(norm: string): boolean {
  return (
    norm.includes("sosyal bilimler 2") ||
    norm.includes("sosyal bilimler2") ||
    norm.includes("sosyal 2") ||
    /sosyal\s+bilimler\s*-\s*2/.test(norm)
  );
}

function matchSubject(
  label: CellValue,
  groupNorm: string,
): AytSubjectKey | null {
  const norm = normalizeLabel(label);
  if (!norm) return null;
  // Grup başlıkları ("AYT-EDEBİYAT-SOSYAL" gibi) ders adı yerine geçmez.
  if (norm.startsWith("ayt")) return null;
  const compact = norm.replace(/\s+/g, "");
  if (norm.includes("edebiyat")) return "edebiyat";
  if (norm.includes("matematik")) return "matematik";
  if (norm.includes("geometri")) return "geometri";
  if (norm.includes("fizik")) return "fizik";
  if (norm.includes("kimya")) return "kimya";
  if (norm.includes("biyoloji")) return "biyoloji";
  if (norm.includes("felsefe")) return "felsefe";
  if (norm.includes("din kulturu") || norm === "din") return "din";
  if (norm.includes("tarih")) {
    // "TARİH-1" / "TARİH 2" gibi numaralı başlıklar grup satırından bağımsız
    // olarak ayrıştırılır; numara yoksa grup başlığına göre karar verilir.
    if (/tarih-?1\b/.test(compact)) return "tarih1";
    if (/tarih-?2\b/.test(compact)) return "tarih2";
    return isGroup2(groupNorm) ? "tarih2" : "tarih1";
  }
  if (norm.includes("cografya")) {
    if (/cografya-?1\b/.test(compact)) return "cografya1";
    if (/cografya-?2\b/.test(compact)) return "cografya2";
    return isGroup2(groupNorm) ? "cografya2" : "cografya1";
  }
  return null;
}

function findHeaderRow(matrix: SheetMatrix): number {
  const limit = Math.min(matrix.length, 10);
  for (let i = 0; i < limit; i++) {
    const row = matrix[i] ?? [];
    let hasNumber = false;
    let hasName = false;
    let hasCounts = false;
    for (const cell of row) {
      const kind = classifyHeader(cell).kind;
      if (kind === "number") hasNumber = true;
      else if (kind === "name") hasName = true;
      else if (kind === "d" || kind === "y" || kind === "n") hasCounts = true;
    }
    // Başlık satırı hem numara hem ad/der sütunu içermeli; böylece başlık
    // üstündeki "SINIF NUMARASI" gibi açıklama satırları yanlış seçilmez.
    if (hasNumber && (hasName || hasCounts)) return i;
  }
  return -1;
}

function findGroupRow(matrix: SheetMatrix, headerRow: number): number {
  const limit = Math.max(0, Math.min(headerRow, 6));
  let best = -1;
  let bestCount = 0;
  for (let i = 0; i < limit; i++) {
    const row = matrix[i] ?? [];
    let count = 0;
    for (const cell of row) {
      if (isAytGroupLabel(cell)) count += 1;
    }
    if (count > bestCount) {
      best = i;
      bestCount = count;
    }
  }
  return best;
}

function buildGroupLabels(
  matrix: SheetMatrix,
  groupRow: number,
  width: number,
): string[] {
  const labels = new Array<string>(width).fill("");
  if (groupRow < 0) return labels;
  const row = matrix[groupRow] ?? [];
  let current = "";
  for (let c = 0; c < width; c++) {
    const text = cellText(row, c);
    if (text) {
      current = isAytGroupLabel(text) ? normalizeLabel(text) : "";
    }
    labels[c] = current;
  }
  return labels;
}

function buildSubjectLabels(
  matrix: SheetMatrix,
  subjectRow: number,
  header: SheetMatrix[number],
  groupLabels: string[],
  width: number,
): Array<AytSubjectKey | null> {
  const labels = new Array<AytSubjectKey | null>(width).fill(null);
  if (subjectRow < 0) return labels;
  const row = matrix[subjectRow] ?? [];
  let current: AytSubjectKey | null = null;
  for (let c = 0; c < width; c++) {
    const info = classifyHeader(header[c]);
    if (
      info.kind === "number" ||
      info.kind === "name" ||
      info.kind === "dept" ||
      info.kind === "score" ||
      info.kind === "rank"
    ) {
      current = null;
      labels[c] = null;
      continue;
    }

    const text = cellText(row, c);
    if (text) {
      current = matchSubject(text, groupLabels[c] ?? "");
    }
    labels[c] =
      info.kind === "d" || info.kind === "y" || info.kind === "n" || info.kind === "net"
        ? current
        : null;
  }
  return labels;
}

function fieldFromSheetName(name: string): AytScoreField | null {
  const norm = normalizeLabel(name);
  if (norm === "say" || norm.startsWith("say ")) return "say";
  if (norm === "ea" || norm.startsWith("ea ")) return "ea";
  if (norm === "soz" || norm.startsWith("soz ")) return "soz";
  return null;
}

function emptyCounts(): AytSubjectCounts {
  return { d: 0, y: 0, n: 0 };
}

function subjectNet(counts: AytSubjectCounts | undefined): number {
  if (!counts) return 0;
  return Math.round((counts.d - counts.y / 4) * 100) / 100;
}

export function computeAytGroupNets(subjects: AytSubjects): AytGroupNets {
  const edebiyatSos1 = Math.round(
    (subjectNet(subjects.edebiyat) +
      subjectNet(subjects.tarih1) +
      subjectNet(subjects.cografya1)) *
      100,
  ) / 100;
  const sosyal2 = Math.round(
    (subjectNet(subjects.tarih2) +
      subjectNet(subjects.cografya2) +
      subjectNet(subjects.felsefe) +
      subjectNet(subjects.din)) *
      100,
  ) / 100;
  const matematik = Math.round(
    (subjectNet(subjects.matematik) + subjectNet(subjects.geometri)) * 100,
  ) / 100;
  const fen = Math.round(
    (subjectNet(subjects.fizik) +
      subjectNet(subjects.kimya) +
      subjectNet(subjects.biyoloji)) *
      100,
  ) / 100;
  return {
    edebiyatSos1,
    sosyal2,
    matematik,
    fen,
    sayNet: Math.round((matematik + fen) * 100) / 100,
    eaNet: Math.round((matematik + edebiyatSos1) * 100) / 100,
    sozNet: Math.round((edebiyatSos1 + sosyal2) * 100) / 100,
  };
}

function safeNameKey(name: string): string {
  return normalizeLabel(name).replace(/\s+/g, " ");
}

/**
 * Öğrenci numarasını sekmeden bağımsız kanonik anahtara çevirir. "01042" ve
 * "1042" aynı öğrenciyi işaret etmelidir; bu yüzden baştaki sıfırlar atılır.
 */
function canonicalNumberKey(studentNumber: string): string {
  const trimmed = studentNumber.trim();
  if (!/^\d+$/.test(trimmed)) return trimmed;
  return String(parseInt(trimmed, 10));
}

function rowMatchKey(studentNumber: string, studentName: string): string {
  if (studentNumber) return `no:${canonicalNumberKey(studentNumber)}`;
  return `ad:${safeNameKey(studentName)}`;
}

function parseAytSheet(
  matrix: SheetMatrix,
  sheetName: string,
): ParsedAytSheet {
  const warnings: ParseIssue[] = [];
  const errors: string[] = [];
  const rows: AytImportRow[] = [];
  const headerRow = findHeaderRow(matrix);
  const sheetField = fieldFromSheetName(sheetName);

  if (headerRow === -1) {
    return {
      sheetName,
      scoreField: sheetField,
      headerRow: -1,
      rows,
      warnings,
      errors: ['Başlık satırı bulunamadı: "Numara" başlıklı satır yok.'],
    };
  }

  const header = matrix[headerRow] ?? [];
  let width = header.length;
  for (let i = 0; i < matrix.length; i++) {
    width = Math.max(width, matrix[i]?.length ?? 0);
  }

  const groupRow = findGroupRow(matrix, headerRow);
  const subjectRow = headerRow - 1;
  const groupLabels = buildGroupLabels(matrix, groupRow, width);
  const subjectLabels = buildSubjectLabels(
    matrix,
    subjectRow,
    header,
    groupLabels,
    width,
  );

  const numberCols: number[] = [];
  const nameCols: number[] = [];
  const subjectCols = new Map<
    AytSubjectKey,
    { d: number | null; y: number | null; n: number | null }
  >();
  const scoreCols = new Map<AytScoreField, number>();
  const rankCols = new Map<AytScoreField, Partial<Record<RankKey, number>>>();

  let activeScore: AytScoreField | null = sheetField;
  for (let c = 0; c < width; c++) {
    const info = classifyHeader(header[c]);
    if (info.kind === "number") {
      numberCols.push(c);
      continue;
    }
    if (info.kind === "name") {
      nameCols.push(c);
      continue;
    }
    if (info.kind === "dept") {
      continue;
    }
    if (info.kind === "score" && info.scoreField) {
      activeScore = info.scoreField;
      if (!scoreCols.has(info.scoreField)) scoreCols.set(info.scoreField, c);
      continue;
    }
    if (info.kind === "rank" && info.rankKey) {
      if (!activeScore) continue;
      const current = rankCols.get(activeScore) ?? {};
      if (current[info.rankKey] === undefined) {
        current[info.rankKey] = c;
        rankCols.set(activeScore, current);
      }
      continue;
    }

    const subject = subjectLabels[c];
    if (!subject) continue;

    let block = subjectCols.get(subject);
    if (!block) {
      block = { d: null, y: null, n: null };
      subjectCols.set(subject, block);
    }
    if (info.kind === "d" && block.d === null) block.d = c;
    else if (info.kind === "y" && block.y === null) block.y = c;
    else if (info.kind === "n" && block.n === null) block.n = c;
    else if (info.kind === "net") continue;
  }

  if (numberCols.length === 0) {
    errors.push("Numara sütunu bulunamadı.");
  }
  if (subjectCols.size === 0) {
    errors.push("AYT ders sütunları (D/Y/N) bulunamadı.");
  }

  const seen = new Map<string, number>();
  for (let i = headerRow + 1; i < matrix.length; i++) {
    const row = matrix[i] ?? [];
    const rowNo = i + 1;

    let studentNumber = "";
    for (const col of numberCols) {
      studentNumber = normalizeStudentNumber(row[col]);
      if (studentNumber) break;
    }

    let studentName = "";
    for (const col of nameCols) {
      const text = cellText(row, col);
      if (text) {
        studentName = text;
        break;
      }
    }

    if (!studentNumber && !studentName) continue;

    const matchKey = rowMatchKey(studentNumber, studentName);
    if (seen.has(matchKey)) {
      warnings.push({
        row: rowNo,
        message: `${studentNumber || studentName} bu sayfada tekrar ediyor (ilk kayıt satır ${seen.get(matchKey)}); ilk kayıt alındı.`,
      });
      continue;
    }

    const subjects: AytSubjects = {};
    for (const key of SUBJECT_KEYS) {
      const block = subjectCols.get(key);
      if (!block) continue;
      const counts = emptyCounts();
      let found = false;
      if (block.d !== null) {
        const value = toNumber(row[block.d]);
        if (value !== undefined) {
          counts.d = value;
          found = true;
        }
      }
      if (block.y !== null) {
        const value = toNumber(row[block.y]);
        if (value !== undefined) {
          counts.y = value;
          found = true;
        }
      }
      if (block.n !== null) {
        const value = toNumber(row[block.n]);
        if (value !== undefined) {
          counts.n = value;
          found = true;
        }
      }
      if (found) subjects[key] = counts;
    }

    const scores: AytScores = {};
    for (const [field, col] of scoreCols.entries()) {
      const score = toNumber(row[col]);
      const entry: AytScoreEntry = {};
      if (score !== undefined) entry.score = score;
      const ranks = rankCols.get(field);
      if (ranks) {
        for (const [rankKey, rankCol] of Object.entries(ranks) as Array<
          [RankKey, number]
        >) {
          const value = toNumber(row[rankCol]);
          if (value !== undefined) entry[rankKey] = value;
        }
      }
      if (Object.keys(entry).length > 0) scores[field] = entry;
    }

    seen.set(matchKey, rowNo);
    rows.push({
      studentNumber,
      studentName: studentName || undefined,
      matchKey,
      scores,
      subjects,
      groupNets: computeAytGroupNets(subjects),
    });
  }

  return {
    sheetName,
    scoreField: sheetField ?? activeScore,
    headerRow,
    rows,
    warnings,
    errors,
  };
}

function mergeAytRows(parsedSheets: ParsedAytSheet[]): AytImportRow[] {
  const merged = new Map<string, AytImportRow>();
  const byNumber = new Map<string, string>();
  const byName = new Map<string, string>();
  const order: string[] = [];

  const resolveExistingKey = (
    numberKey: string,
    nameKey: string,
  ): string | undefined => {
    if (numberKey && byNumber.has(numberKey)) {
      return byNumber.get(numberKey);
    }
    if (nameKey && byName.has(nameKey)) return byName.get(nameKey);
    return undefined;
  };

  for (const sheet of parsedSheets) {
    for (const row of sheet.rows) {
      // Birleştirme anahtarı: varsa kanonik numara, yoksa normalize ad soyad.
      // Sekme sırası önemli değildir; aynı numara/ad farklı sekmede aynı kayda
      // düşer. Böylece SAY 3.'sü ile EA 3.'sü sıra numarasıyla karışmaz.
      const numberKey = row.studentNumber
        ? canonicalNumberKey(row.studentNumber)
        : "";
      const nameKey = row.studentName ? safeNameKey(row.studentName) : "";
      const existingKey = resolveExistingKey(numberKey, nameKey);

      if (!existingKey) {
        const key = row.matchKey;
        merged.set(key, {
          ...row,
          scores: { ...row.scores },
          subjects: { ...row.subjects },
          groupNets: { ...row.groupNets },
        });
        order.push(key);
        if (numberKey) byNumber.set(numberKey, key);
        if (nameKey) byName.set(nameKey, key);
        continue;
      }

      const existing = merged.get(existingKey)!;
      // Sonraki sekmelerde görülen numara/ad da aynı kayda yönlensin.
      if (numberKey) byNumber.set(numberKey, existingKey);
      if (nameKey) byName.set(nameKey, existingKey);

      // İlk gelen kaydın adı, numarası ve dersleri korunur; yalnızca boş
      // alanlar tamamlanır. Böylece EA/SÖZ sekmesi SAY kaydını ezmez.
      if (!existing.studentNumber && row.studentNumber) {
        existing.studentNumber = row.studentNumber;
      }
      if (!existing.studentName && row.studentName) {
        existing.studentName = row.studentName;
      }
      for (const [field, score] of Object.entries(row.scores) as Array<
        [AytScoreField, AytScoreEntry]
      >) {
        const current = existing.scores[field];
        if (!current) {
          existing.scores[field] = { ...score };
          continue;
        }
        // Mevcut puan/sıralama değerlerinin üzerine yazılmaz; yalnız eksik
        // alanlar doldurulur.
        for (const [key, value] of Object.entries(score)) {
          const rankKey = key as keyof AytScoreEntry;
          if (current[rankKey] === undefined && value !== undefined) {
            current[rankKey] = value;
          }
        }
      }
      for (const key of SUBJECT_KEYS) {
        if (!existing.subjects[key] && row.subjects[key]) {
          existing.subjects[key] = { ...row.subjects[key]! };
        }
      }
    }
  }

  return order.map((key) => {
    const row = merged.get(key)!;
    return {
      ...row,
      groupNets: computeAytGroupNets(row.subjects),
    };
  });
}

function isAytSheetName(name: string): boolean {
  return fieldFromSheetName(name) !== null;
}

export function detectAytWorkbook(sheets: SheetInput[]): boolean {
  const hasScoreSheets = sheets.filter((sheet) => isAytSheetName(sheet.name)).length >= 2;
  if (hasScoreSheets) return true;
  for (const sheet of sheets) {
    const limit = Math.min(sheet.matrix.length, 6);
    for (let i = 0; i < limit; i++) {
      const row = sheet.matrix[i] ?? [];
      for (const cell of row) {
        // Yalnızca "AYT-..." ile başlayan grup başlıkları tür tespiti için
        // kullanılır; "TYT-AYT Deneme" gibi başlıklar yanlış eşleşmez.
        if (normalizeLabel(cell).startsWith("ayt")) return true;
      }
    }
  }
  return false;
}

export function parseAytWorkbook(sheets: SheetInput[]): ParsedAytWorkbook {
  const named = sheets.filter((sheet) => isAytSheetName(sheet.name));
  const candidates = named.length > 0 ? named : sheets;

  const parsedSheets: ParsedAytSheet[] = [];
  const errors: string[] = [];
  const warnings: ParseIssue[] = [];

  for (const sheet of candidates) {
    const result = parseAytSheet(sheet.matrix, sheet.name);
    if (result.errors.length > 0) {
      for (const message of result.errors) {
        errors.push(`${sheet.name}: ${message}`);
      }
    }
    for (const warning of result.warnings) {
      warnings.push({
        ...warning,
        message: `${sheet.name}: ${warning.message}`,
      });
    }
    if (result.headerRow >= 0 && result.rows.length >= 0) {
      parsedSheets.push(result);
    }
  }

  // Birleştirmede SAY sekmesi önceliklidir; EA/SÖZ sekmeleri yalnızca kendi
  // puan/sıralama bloklarını ekler. Böylece sekme sırası değişse de ad,
  // numara ve ders verisi SAY kaydından korunur.
  const fieldRank = (field: AytScoreField | null): number => {
    if (field === "say") return 0;
    if (field === "ea") return 1;
    if (field === "soz") return 2;
    return 3;
  };
  const mergeOrder = [...parsedSheets].sort(
    (a, b) => fieldRank(a.scoreField) - fieldRank(b.scoreField),
  );
  const rows = mergeAytRows(mergeOrder);
  const usableSheets = parsedSheets.filter(
    (sheet) => sheet.headerRow >= 0 && sheet.rows.length > 0,
  );
  if (usableSheets.length === 0 && errors.length === 0) {
    errors.push("Dosyada AYT öğrenci satırı bulunamadı.");
  }

  const format =
    usableSheets.length > 1
      ? `AYT sıralı liste (${usableSheets
          .map((sheet) => SCORE_FIELD_LABELS[sheet.scoreField ?? "say"] ?? sheet.sheetName)
          .join(" / ")})`
      : "AYT sıralı liste";

  return {
    format,
    sheets: parsedSheets.map((sheet) => ({
      name: sheet.sheetName,
      scoreField: sheet.scoreField,
      headerRow: sheet.headerRow,
      rowCount: sheet.rows.length,
      warnings: sheet.warnings,
      errors: sheet.errors,
    })),
    rows,
    warnings,
    errors,
  };
}

export function aytScoreFieldLabel(field: AytScoreField | null | undefined): string {
  if (!field) return "—";
  return SCORE_FIELD_LABELS[field] ?? field;
}
