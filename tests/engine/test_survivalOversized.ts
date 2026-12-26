// The survival readers keep a reference too large to lay out as its stored cells: KAPLANMEIER, NELSONAALEN,
// LOGRANK.TEST, RMST, CUMINC, GRAY.TEST, COXPH and COXPH.PREDICT each answered #ERROR! on S!A1:XFD262144. A subject
// is a place every column fills, so stored columns answer as the same cells laid out, through the same checks in the
// same order (part of #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, onEmpty, TALL } from "./oversizedSheets.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";

type Cell = SheetData["data"][number][number];

// The generated cells sit in the first columns of the first rows, so the reference to those columns over TALL rows
// lays the same cells out in the same reading order as the full-width one keeps them. Each sheet draws its own rows
// and row lengths, so the columns' stored places fall out of step.
const [MIN_ROWS, MORE_ROWS, SPAN] = [2, 4, 3];
const SHEET_COLUMNS = 16384;
const TALL_ROWS = 262144;
const huge = (sheet: string): string => `${sheet}!A1:XFD${TALL}`;
const laidOut = (sheet: string): string => `${sheet}!A1:C${TALL}`;

const ERROR_CELLS: Cell[] = [{ v: "=1/0" }, { v: "=NA()" }];
// Refused cells are rare, so most generated formulas answer a table or a number rather than an error.
const REFUSED_ODDS = 0.03;
const DURATIONS: Cell[] = [1, 2, 2, 3, 4, 5, 8, null];
const EVENTS: Cell[] = [0, 1, 1, true, null];
const CAUSES: Cell[] = [0, 1, 1, 2, null];
const GROUPS: Cell[] = ["a", "b", "b", 1, null, { v: '=""' }];
const BASE_SEED = 748;
const SEEDS = 30;

const cellOf = (random: Random, cells: readonly Cell[], refused: readonly Cell[]): Cell =>
  random() < REFUSED_ODDS ? pick(random, [...ERROR_CELLS, ...refused]) : pick(random, cells);
const sheetOf = (random: Random, name: string, cells: readonly Cell[], refused: readonly Cell[] = []): SheetData => ({
  name,
  data: Array.from({ length: MIN_ROWS + Math.floor(random() * MORE_ROWS) }, () =>
    Array.from({ length: 1 + Math.floor(random() * SPAN) }, () => cellOf(random, cells, refused)),
  ),
});

// Each formula over the columns D (durations), E (events), C (causes) and G (groups), `@` standing for a sheet's name.
const FORMULAS = [
  "KAPLANMEIER(@D,@E)",
  'KAPLANMEIER(@D,@E,TRUE,"median")',
  "NELSONAALEN(@D,@E,FALSE,FALSE)",
  "LOGRANK.TEST(@D,@E,@G)",
  "RMST(@D,@E,4,@G,TRUE)",
  "CUMINC(@D,@C,1,@G)",
  "GRAY.TEST(@D,@C,@G,2)",
];

const written = (formula: string, reference: (sheet: string) => string): string =>
  `=ARRAYTOTEXT(${formula.replaceAll(/@([DECG])/g, (_, sheet: string) => reference(sheet))})`;

const isErrorText = (answer: unknown): boolean => typeof answer === "string" && answer.startsWith("#");

/** Each survival reader over stored columns beside the same cells laid out; counts the formulas that answered more than
 *  an error. */
function storedAndLaidOut(answered: number[]): (random: Random, where: string) => void {
  return (random, where) => {
    const sheets = [
      sheetOf(random, "D", DURATIONS, ["x", -1]),
      sheetOf(random, "E", EVENTS, [2]),
      sheetOf(random, "C", CAUSES, [1.5]),
      sheetOf(random, "G", GROUPS),
    ];
    const answers = valuesOn(
      sheets,
      FORMULAS.flatMap((formula) => [written(formula, huge), written(formula, laidOut)]),
    );
    FORMULAS.forEach((formula, at) => {
      assert.deepEqual(answers[2 * at], answers[2 * at + 1], `${where} ${formula}`);
      if (!isErrorText(answers[2 * at])) answered[at] = (answered[at] ?? 0) + 1;
    });
  };
}

describe("the survival readers on a reference too large to lay out, on an empty sheet (part of #748)", () => {
  it("answers #N/A beside a column of another length", () => {
    [
      "=KAPLANMEIER(@,{1;2})",
      "=NELSONAALEN({1;2},@)",
      "=LOGRANK.TEST({1;2},{1;0},@)",
      "=RMST(@,{1;0},3)",
      "=RMST({1;2},{1;0},3,@)",
      "=CUMINC(@,{1;0})",
      "=GRAY.TEST({1;2},{1;0},@)",
      "=COXPH(@,{1;0},{1;2})",
      "=COXPH({1;2},{1;0},@)",
      "=COXPH.PREDICT(@,{1;0},{1;2},{1})",
    ].forEach((formula) => assert.deepEqual(onEmpty(formula), NA_ERROR.code, formula));
  });

  it("reads no subject from blank columns", () => {
    assert.deepEqual(onEmpty('=KAPLANMEIER(@,@,FALSE,"median")'), NA_ERROR.code);
    assert.deepEqual(onEmpty("=ROWS(KAPLANMEIER(@,@))"), 1);
    assert.deepEqual(onEmpty("=ROWS(CUMINC(@,@,1,@,TRUE))"), 1);
    assert.deepEqual(onEmpty("=COXPH(@,@,{1})"), NA_ERROR.code);
  });
});

describe("the survival readers on a reference too large to lay out, holding cells (part of #748)", () => {
  // The rule is that stored columns read as the same cells laid out, so it is checked over generated columns rather
  // than listed case by case.
  it("answer generated stored columns as the same cells laid out", () => {
    const answered = FORMULAS.map(() => 0);
    runSeededChecks(BASE_SEED, SEEDS, [storedAndLaidOut(answered)]);
    FORMULAS.forEach((formula, at) => assert.ok((answered[at] ?? 0) > 0, `${formula} answered only errors`));
  });

  it("reads subjects only where every stored column holds a cell, and keeps their groups", () => {
    const sheets: SheetData[] = [
      {
        name: "D",
        data: [
          [1, null, 2],
          [null, 3],
        ],
      },
      {
        name: "C",
        data: [
          [1, 1, 1],
          [null, 0],
        ],
      },
      {
        name: "G",
        data: [
          ["a", "c", "b"],
          ["c", "a"],
        ],
      },
    ];
    const [stored, written] = valuesOn(sheets, [
      `=ARRAYTOTEXT(CUMINC(${huge("D")},${huge("C")},1,${huge("G")}))`,
      '=ARRAYTOTEXT(CUMINC({1;2;3},{1;1;0},1,{"a";"b";"a"}))',
    ]);
    assert.deepEqual(stored, written);
    assert.match(String(stored), /^group, .*, a, 1, 2, 1, .*, b, 2, 1, 1, /);
  });

  it("answers a stored column's first error cell, past a header's", () => {
    const durations: SheetData = { name: "D", data: [[{ v: "=1/0" }], [{ v: "=NA()" }]] };
    const events: SheetData = { name: "E", data: [[1], [1]] };
    assert.deepEqual(answerOn([durations, events], `=KAPLANMEIER(${huge("D")},${huge("E")})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn([durations, events], `=KAPLANMEIER(${huge("D")},${huge("E")},TRUE)`), NA_ERROR.code);
  });
});

// Covariates too large to lay out hold a subject only on a row they fill across their full width, and only where the
// durations, events and strata are filled too.
const fullRow = Array.from({ length: SHEET_COLUMNS }, (_, at) => at % 2);
const columnRows = (values: readonly Cell[]): Cell[][] => values.map((value) => [value]);
const coxOn = (sheets: SheetData[], strata = ""): unknown => answerOn(sheets, `=COXPH(Y!A1:A${TALL},Y!B1:B${TALL},${huge("X")},"breslow",FALSE${strata})`);
const COX_DATA: SheetData = {
  name: "D",
  data: [
    [2, 1, 0.5],
    [1, 1, 3],
    [3, 0, 1],
  ],
};
const subjectsSheet = (data: Cell[][]): SheetData => ({ name: "Y", data });
const TWO_SUBJECTS: Cell[][] = [
  [1, 1],
  [2, 1],
];
const COX_SUBJECTS: SheetData = {
  name: "Y",
  data: [
    [1, 1, "s"],
    [2, 1],
  ],
};

describe("COXPH's covariates too large to lay out (part of #748)", () => {
  it("answers COXPH's stored covariates without a full row, and #NUM! for a subject filling one", () => {
    assert.deepEqual(answerOn([COX_DATA], `=COXPH(D!A1:A${TALL},D!B1:B${TALL},${huge("D")})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(coxOn([COX_SUBJECTS, { name: "X", data: [fullRow] }]), NUM_ERROR.code);
  });

  it("reads no subject where a full covariate row has a blank duration or stratum", () => {
    const covariates: SheetData = { name: "X", data: [fullRow] };
    assert.deepEqual(
      coxOn([
        subjectsSheet([
          [null, 1],
          [2, 1],
        ]),
        covariates,
      ]),
      DIV_ZERO_ERROR.code,
    );
    assert.deepEqual(
      coxOn(
        [
          subjectsSheet([
            [1, 1],
            [2, 1, "s"],
          ]),
          covariates,
        ],
        `,Y!C1:C${TALL}`,
      ),
      DIV_ZERO_ERROR.code,
    );
  });

  it("answers a stored covariate's error cell before #NUM!", () => {
    const covariates: SheetData = { name: "X", data: [fullRow, [{ v: "=NA()" }]] };
    assert.deepEqual(coxOn([subjectsSheet(TWO_SUBJECTS), covariates]), NA_ERROR.code);
  });

  // The header row's error is skipped, and the rest are read row by row: a column-first read would find =NA() first.
  it("answers the first stored covariate error past the header row, in reading order", () => {
    const covariates: SheetData = { name: "X", data: [[null, { v: "=1/0" }], [null, { v: '=VALUE("x")' }], [{ v: "=NA()" }]] };
    const subjects = subjectsSheet([
      ["t", "e"],
      [1, 1],
      [2, 1],
    ]);
    assert.deepEqual(answerOn([subjects, covariates], `=COXPH(Y!A1:A${TALL},Y!B1:B${TALL},${huge("X")},,TRUE)`), VALUE_ERROR.code);
  });

  // Reading every place of a covariate column that is filled down its height, across the other blank columns, would
  // build billions of cells; the column holding fewest stored cells bounds the rows read.
  it("reads a tall stored covariate column without visiting every place of the others", () => {
    const tall: Cell[] = Array.from({ length: TALL_ROWS }, (_, row) => row);
    const sheets = [
      { name: "Y", data: columnRows(tall.map(() => 1)) },
      { name: "X", data: columnRows(tall) },
    ];
    assert.deepEqual(answerOn(sheets, `=COXPH(Y!A1:A${TALL_ROWS},Y!B1:B${TALL_ROWS},X!A1:XFD${TALL_ROWS})`), DIV_ZERO_ERROR.code);
  });
});
