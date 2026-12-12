import { describe, expect, it } from "vitest";
import {
  detectAytWorkbook,
  parseAytWorkbook,
} from "@/lib/exam-import/parse-ayt-results";
import type { SheetMatrix } from "@/lib/exam-import/parse-tyt-results";

const SUBJECT_ORDER: Array<{ label: string; group: string }> = [
  { label: "EDEBİYAT", group: "AYT-EDEBİYAT-SOSYAL" },
  { label: "TARİH", group: "AYT-EDEBİYAT-SOSYAL" },
  { label: "COĞRAFYA", group: "AYT-EDEBİYAT-SOSYAL" },
  { label: "TARİH", group: "AYT-SOSYAL BİLİMLER -2" },
  { label: "COĞRAFYA", group: "AYT-SOSYAL BİLİMLER -2" },
  { label: "FELSEFE", group: "AYT-SOSYAL BİLİMLER -2" },
  { label: "DİN KÜLTÜRÜ", group: "AYT-SOSYAL BİLİMLER -2" },
  { label: "MATEMATİK", group: "AYT-MATEMATİK" },
  { label: "GEOMETRİ", group: "AYT-MATEMATİK" },
  { label: "FİZİK", group: "AYT-FEN BİLİMLERİ" },
  { label: "KİMYA", group: "AYT-FEN BİLİMLERİ" },
  { label: "BİYOLOJİ", group: "AYT-FEN BİLİMLERİ" },
];

const START = 3;
const WIDTH_PER_SUBJECT = 3;
const SCORE_COL = START + SUBJECT_ORDER.length * WIDTH_PER_SUBJECT;
const RANK_COLS = [
  "GENEL",
  "KURUM",
  "SUBE",
  "SINIF",
  "OSYM24",
  "OSYM25",
  "OSYM26",
] as const;

function columnOfSubject(index: number): number {
  return START + index * WIDTH_PER_SUBJECT;
}

function buildMatrix(options?: {
  number?: string;
  name?: string;
  correct?: number;
  wrong?: number;
  blank?: number;
  score?: number;
  scoreHeader?: string;
}): SheetMatrix {
  const correct = options?.correct ?? 10;
  const wrong = options?.wrong ?? 2;
  const blank = options?.blank ?? 3;
  const width = SCORE_COL + 1 + RANK_COLS.length;

  const row0: Array<string | null> = new Array(width).fill(null);
  SUBJECT_ORDER.forEach((subject, index) => {
    row0[columnOfSubject(index)] = subject.group;
  });

  const row1: Array<string | null> = new Array(width).fill(null);
  SUBJECT_ORDER.forEach((subject, index) => {
    row1[columnOfSubject(index)] = subject.label;
  });

  const row2: Array<string | null> = new Array(width).fill(null);
  row2[1] = "Numara";
  row2[2] = "AD VE SOYAD";
  SUBJECT_ORDER.forEach((_, index) => {
    const column = columnOfSubject(index);
    row2[column] = "D";
    row2[column + 1] = "Y";
    row2[column + 2] = "N";
  });
  row2[SCORE_COL] = options?.scoreHeader ?? "SAY PUANI";
  RANK_COLS.forEach((rank, index) => {
    row2[SCORE_COL + 1 + index] = rank;
  });

  const data: Array<string | number | null> = new Array(width).fill(null);
  data[1] = options?.number ?? "1042";
  data[2] = options?.name ?? "Ayşe Yılmaz";
  SUBJECT_ORDER.forEach((_, index) => {
    const column = columnOfSubject(index);
    data[column] = correct;
    data[column + 1] = wrong;
    data[column + 2] = blank;
  });
  data[SCORE_COL] = options?.score ?? 300;
  RANK_COLS.forEach((_, index) => {
    data[SCORE_COL + 1 + index] = 1000 + index;
  });

  return [row0, row1, row2, data];
}

describe("detectAytWorkbook", () => {
  it("SAY / EA / SÖZ sekmelerini AYT olarak algılar", () => {
    expect(
      detectAytWorkbook([
        { name: "SAY", matrix: buildMatrix() },
        { name: "EA", matrix: buildMatrix() },
        { name: "SÖZ", matrix: buildMatrix() },
      ]),
    ).toBe(true);
  });

  it("AYT başlığı içeren tek sayfayı AYT olarak algılar", () => {
    expect(
      detectAytWorkbook([{ name: "Liste", matrix: buildMatrix() }]),
    ).toBe(true);
  });

  it("TYT formatındaki sayfayı AYT algılamaz", () => {
    expect(
      detectAytWorkbook([
        {
          name: "TYT",
          matrix: [
            ["Numara", "AD VE SOYAD", "TÜRKÇE", "MATEMATİK"],
            ["", "", "NET", "NET"],
            ["1042", "Ayşe", 10, 20],
          ],
        },
      ]),
    ).toBe(false);
  });

  it("başlıkta TYT-AYT yazması AYT algısına yol açmaz", () => {
    expect(
      detectAytWorkbook([
        {
          name: "Liste",
          matrix: [
            ["TYT-AYT 12. DENEME"],
            ["Numara", "AD VE SOYAD", "TÜRKÇE", "MATEMATİK"],
            ["1042", "Ayşe", 10, 20],
          ],
        },
      ]),
    ).toBe(false);
  });
});

describe("parseAytWorkbook", () => {
  it("grup başlıklarını ileri doldurur ve tarih/coğrafya ayrımını yapar", () => {
    const result = parseAytWorkbook([
      { name: "SAY", matrix: buildMatrix() },
      { name: "EA", matrix: buildMatrix({ score: 400, scoreHeader: "EA PUANI" }) },
      { name: "SÖZ", matrix: buildMatrix({ score: 500, scoreHeader: "SÖZ PUANI" }) },
    ]);

    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(1);
    const row = result.rows[0];
    expect(row.studentNumber).toBe("1042");
    expect(row.subjects.tarih1).toEqual({ d: 10, y: 2, n: 3 });
    expect(row.subjects.tarih2).toEqual({ d: 10, y: 2, n: 3 });
    expect(row.scores.say?.score).toBe(300);
    expect(row.scores.ea?.score).toBe(400);
    expect(row.scores.soz?.score).toBe(500);
    expect(row.scores.say?.genel).toBe(1000);
    expect(row.scores.say?.osym26).toBe(1006);
  });

  it("alan netlerini doğru hesaplar", () => {
    const result = parseAytWorkbook([{ name: "SAY", matrix: buildMatrix() }]);
    const nets = result.rows[0].groupNets;
    const subjectNet = 10 - 2 / 4;
    expect(nets.edebiyatSos1).toBeCloseTo(subjectNet * 3, 2);
    expect(nets.sosyal2).toBeCloseTo(subjectNet * 4, 2);
    expect(nets.matematik).toBeCloseTo(subjectNet * 2, 2);
    expect(nets.fen).toBeCloseTo(subjectNet * 3, 2);
    expect(nets.sayNet).toBeCloseTo(subjectNet * 5, 2);
    expect(nets.eaNet).toBeCloseTo(subjectNet * 5, 2);
    expect(nets.sozNet).toBeCloseTo(subjectNet * 7, 2);
  });

  it("numarası olmayan satırı ad soyad ile birleştirir", () => {
    const say = buildMatrix({ number: "", name: "Ayşe Yılmaz", score: 300 });
    const ea = buildMatrix({
      number: "",
      name: "Ayşe Yılmaz",
      score: 400,
      scoreHeader: "EA PUANI",
    });
    const result = parseAytWorkbook([
      { name: "SAY", matrix: say },
      { name: "EA", matrix: ea },
    ]);

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].scores.say?.score).toBe(300);
    expect(result.rows[0].scores.ea?.score).toBe(400);
  });

  it("numaralı ders başlıklarını grup satırı olmadan ayrıştırır", () => {
    const matrix: SheetMatrix = [
      [null, null, null],
      [
        null,
        null,
        null,
        "TARİH-1",
        "TARİH-2",
        "COĞRAFYA-1",
        "COĞRAFYA-2",
        "MATEMATİK",
      ],
      [
        null,
        "Numara",
        "AD VE SOYAD",
        "D",
        "D",
        "D",
        "D",
        "D",
        "SAY PUANI",
        "GENEL SIRALAMA",
        "OSYM 2026",
      ],
      [null, 1042, "Ayşe Yılmaz", 5, 6, 7, 8, 9, 350, 4321, 987],
    ];

    const result = parseAytWorkbook([{ name: "Liste", matrix }]);

    expect(result.errors).toEqual([]);
    const row = result.rows[0];
    expect(row.subjects.tarih1?.d).toBe(5);
    expect(row.subjects.tarih2?.d).toBe(6);
    expect(row.subjects.cografya1?.d).toBe(7);
    expect(row.subjects.cografya2?.d).toBe(8);
    expect(row.subjects.matematik?.d).toBe(9);
    expect(row.scores.say?.score).toBe(350);
    expect(row.scores.say?.genel).toBe(4321);
    expect(row.scores.say?.osym26).toBe(987);
  });

  it("NO/SIRA sütununu numara sanmaz; sekmeleri gerçek NUMARA ile birleştirir", () => {
    type StudentSeed = { no: number; number: number; name: string };

    const buildNoMatrix = (
      students: StudentSeed[],
      scoreHeader: string,
      baseScore: number,
    ): SheetMatrix => {
      // 0. sütun sıra numarası (NO), 2. sütun gerçek öğrenci numarası.
      const matrix: SheetMatrix = [
        [null, null, null],
        [null, null, null, "MATEMATİK"],
        [
          "NO",
          "AD VE SOYAD",
          "NUMARA",
          "D",
          "Y",
          "N",
          scoreHeader,
          "GENEL SIRALAMA",
        ],
      ];
      students.forEach((student, index) => {
        matrix.push([
          index + 1,
          student.name,
          student.number,
          10,
          2,
          3,
          baseScore + index,
          5000 + index,
        ]);
      });
      return matrix;
    };

    const sayStudents: StudentSeed[] = [
      { no: 1, number: 1001, name: "Ali Vural" },
      { no: 2, number: 1002, name: "Fatma Büşra Acar" },
      { no: 3, number: 1003, name: "Yağız Berat Çevik" },
    ];
    // EA sekmesi farklı sırada; sıra numarasına göre birleştirilirse kaymalar
    // oluşur, numaraya göre birleştirilirse doğru eşleşir.
    const eaStudents: StudentSeed[] = [
      { no: 1, number: 1002, name: "Fatma Büşra Acar" },
      { no: 2, number: 1003, name: "Yağız Berat Çevik" },
      { no: 3, number: 1001, name: "Ali Vural" },
    ];

    const result = parseAytWorkbook([
      { name: "SAY", matrix: buildNoMatrix(sayStudents, "SAY PUANI", 300) },
      { name: "EA", matrix: buildNoMatrix(eaStudents, "EA PUANI", 400) },
      { name: "SÖZ", matrix: buildNoMatrix(eaStudents, "SÖZ PUANI", 500) },
    ]);

    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(3);
    const names = result.rows.map((row) => row.studentName);
    expect(new Set(names).size).toBe(3);

    const byNumber = new Map(
      result.rows.map((row) => [row.studentNumber, row]),
    );
    const ali = byNumber.get("1001");
    const fatma = byNumber.get("1002");
    const yagiz = byNumber.get("1003");

    expect(ali?.studentName).toBe("Ali Vural");
    expect(ali?.scores.say?.score).toBe(300);
    expect(ali?.scores.ea?.score).toBe(402);

    expect(fatma?.studentName).toBe("Fatma Büşra Acar");
    expect(fatma?.scores.say?.score).toBe(301);
    expect(fatma?.scores.ea?.score).toBe(400);

    expect(yagiz?.studentName).toBe("Yağız Berat Çevik");
    expect(yagiz?.scores.say?.score).toBe(302);
    expect(yagiz?.scores.ea?.score).toBe(401);
  });

  it("80 öğrenciyi sekmeler farklı sırada olsa da tek kayıtta birleştirir", () => {
    type StudentSeed = { number: number; name: string };

    const students: StudentSeed[] = Array.from({ length: 80 }, (_, i) => ({
      number: 2000 + i,
      name: `Öğrenci ${String(i + 1).padStart(3, "0")}`,
    }));
    const reversed = [...students].reverse();
    const rotated = [...students.slice(40), ...students.slice(0, 40)];

    const build = (
      list: StudentSeed[],
      scoreHeader: string,
      baseScore: number,
    ): SheetMatrix => {
      const matrix: SheetMatrix = [
        [null, null, null],
        [null, null, null, "MATEMATİK"],
        [
          "NO",
          "AD VE SOYAD",
          "NUMARA",
          "D",
          "Y",
          "N",
          scoreHeader,
          "GENEL SIRALAMA",
        ],
      ];
      list.forEach((student) => {
        matrix.push([
          list.indexOf(student) + 1,
          student.name,
          student.number,
          10,
          2,
          3,
          baseScore + (student.number - 2000),
          9000 + (student.number - 2000),
        ]);
      });
      return matrix;
    };

    const result = parseAytWorkbook([
      { name: "SAY", matrix: build(students, "SAY PUANI", 300) },
      { name: "EA", matrix: build(reversed, "EA PUANI", 400) },
      { name: "SÖZ", matrix: build(rotated, "SÖZ PUANI", 500) },
    ]);

    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(80);
    const numbers = new Set(result.rows.map((row) => row.studentNumber));
    expect(numbers.size).toBe(80);
    for (const row of result.rows) {
      const offset = Number(row.studentNumber) - 2000;
      expect(row.scores.say?.score).toBe(300 + offset);
      expect(row.scores.ea?.score).toBe(400 + offset);
      expect(row.scores.soz?.score).toBe(500 + offset);
    }
  });
});
