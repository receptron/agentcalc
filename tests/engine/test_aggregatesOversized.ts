// The weighted statistics, the A functions and the unique counts keep a reference too large to lay out as its stored
// cells: AVERAGE.WEIGHTED, MEDIAN.WEIGHTED, PERCENTILE.WEIGHTED, STDEV.WEIGHTED, AVERAGEA, MAXA, MINA, VARA, VARPA,
// STDEVA, STDEVPA, COUNTUNIQUE, COUNTUNIQUEIFS and META.ANALYSIS each answered #ERROR! on S!A1:XFD262144. Each skips a blank cell, so
// stored cells answer as the same cells laid out (part of #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, onEmpty, TALL } from "./oversizedSheets.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";

type Cell = SheetData["data"][number][number];

// The generated cells sit in the first columns of the first rows, so the reference to just those rows and columns
// lays the same cells out in the same reading order as the full-width one keeps them; the blank cells it leaves out
// are skipped either way. Each sheet draws its own rows and row lengths, so the sheets' stored places fall out of step.
const [MIN_ROWS, MORE_ROWS, SPAN] = [2, 4, 3];
const huge = (sheet: string): string => `${sheet}!A1:XFD${TALL}`;
const laidOut = (sheet: string): string => `${sheet}!A1:C${MIN_ROWS + MORE_ROWS}`;

const ERROR_CELLS: Cell[] = [{ v: "=1/0" }, { v: "=NA()" }];
// Error cells are rare, so most generated formulas answer a number rather than an error.
const ERROR_ODDS = 0.02;
const VALUES: Cell[] = [1, 2, 2.5, -3, 4, true, false, "x", { v: '=""' }, { v: "=2*3" }, null];
const WEIGHTS: Cell[] = [1, 2, 0.5, 3, 4, null, "w"];
const LABELS: Cell[] = ["east", "west", "East", 1, null];
const BASE_SEED = 748;
const SEEDS = 30;

const sheetOf = (random: Random, name: string, cells: readonly Cell[]): SheetData => ({
  name,
  data: Array.from({ length: MIN_ROWS + Math.floor(random() * MORE_ROWS) }, () =>
    Array.from({ length: 1 + Math.floor(random() * SPAN) }, () => (random() < ERROR_ODDS ? pick(random, ERROR_CELLS) : pick(random, cells))),
  ),
});

// Each formula over the sheets V (values), W (weights) and L (labels), `@` standing for a sheet's name.
const FORMULAS = [
  "AVERAGE.WEIGHTED(@V,@W)",
  "AVERAGE.WEIGHTED(@V,@W,5,1)",
  "MEDIAN.WEIGHTED(@V,@W)",
  "PERCENTILE.WEIGHTED(@V,@W,0.3)",
  "STDEV.WEIGHTED(@V,@W,1)",
  "AVERAGEA(@V)",
  "MAXA(@V,-10)",
  "MINA(@V)",
  "VARA(@V)",
  "VARPA(@V)",
  "STDEVA(@V)",
  "STDEVPA(@V)",
  "COUNTUNIQUE(@V)",
  'COUNTUNIQUE(@V,"x",@L)',
  'COUNTUNIQUEIFS(@V,@L,"east")',
  'COUNTUNIQUEIFS(@V,@L,"<>west",@W,">0")',
  "ARRAYTOTEXT(META.ANALYSIS(@V,@W))",
  'ARRAYTOTEXT(META.ANALYSIS(@V,@W,"pm",@L))',
];

const written = (formula: string, reference: (sheet: string) => string): string =>
  `=${formula.replaceAll(/@([VWL])/g, (_, sheet: string) => reference(sheet))}`;

const isErrorText = (answer: unknown): boolean => typeof answer === "string" && answer.startsWith("#");

/** Each reader over stored cells beside the same cells laid out; counts the formulas that answered more than an error. */
function storedAndLaidOut(answered: number[]): (random: Random, where: string) => void {
  return (random, where) => {
    const sheets = [sheetOf(random, "V", VALUES), sheetOf(random, "W", WEIGHTS), sheetOf(random, "L", LABELS)];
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

describe("the weighted statistics, the A functions and the unique counts on an empty reference too large to lay out (part of #748)", () => {
  it("reads no value from its blank cells", () => {
    ["=AVERAGEA(@)", "=VARA(@)", "=STDEVA(@,1)", "=AVERAGE.WEIGHTED(@,@)", "=STDEV.WEIGHTED(@,@)"].forEach((formula) =>
      assert.deepEqual(onEmpty(formula), DIV_ZERO_ERROR.code, formula),
    );
    assert.deepEqual(onEmpty("=MAXA(@)"), 0);
    assert.deepEqual(onEmpty("=MINA(@,-2)"), -2);
    assert.deepEqual(onEmpty("=COUNTUNIQUE(@,1,1)"), 1);
    assert.deepEqual(onEmpty('=COUNTUNIQUEIFS(@,@,"")'), 0);
  });

  it("answers #VALUE! for a side of another shape", () => {
    [
      "=AVERAGE.WEIGHTED(@,{1;2})",
      "=MEDIAN.WEIGHTED({1;2},@)",
      "=PERCENTILE.WEIGHTED(@,{1},0.5)",
      '=COUNTUNIQUEIFS(@,S!A1:B2,"x")',
      "=META.ANALYSIS(@,{1;2})",
      "=META.ANALYSIS({1;2},@)",
      '=META.ANALYSIS(@,@,"dl",{"a"})',
    ].forEach((formula) => assert.deepEqual(onEmpty(formula), VALUE_ERROR.code, formula));
  });
});

describe("the weighted statistics, the A functions and the unique counts on a reference too large to lay out, holding cells (part of #748)", () => {
  // The rule is that stored cells read as the same cells laid out, so it is checked over generated sheets rather
  // than listed case by case.
  it("answer generated stored cells as the same cells laid out", () => {
    const answered = FORMULAS.map(() => 0);
    runSeededChecks(BASE_SEED, SEEDS, [storedAndLaidOut(answered)]);
    FORMULAS.forEach((formula, at) => assert.ok((answered[at] ?? 0) > 0, `${formula} answered only errors`));
  });

  it("answers the first error cell, values before weights", () => {
    const sheets: SheetData[] = [
      { name: "V", data: [[1, { v: "=NA()" }]] },
      { name: "W", data: [[{ v: "=1/0" }, 1]] },
    ];
    assert.deepEqual(answerOn(sheets, `=AVERAGE.WEIGHTED(${huge("V")},${huge("W")})`), NA_ERROR.code);
    assert.deepEqual(answerOn(sheets, `=MAXA(${huge("W")},${huge("V")})`), DIV_ZERO_ERROR.code);
  });
});
