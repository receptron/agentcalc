// The weighted statistics, the A functions and the unique counts keep a reference too large to lay out as its stored
// cells: AVERAGE.WEIGHTED, MEDIAN.WEIGHTED, PERCENTILE.WEIGHTED, STDEV.WEIGHTED, AVERAGEA, MAXA, MINA, VARA, VARPA,
// STDEVA, STDEVPA, COUNTUNIQUE, COUNTUNIQUEIFS and META.ANALYSIS each answered #ERROR! on S!A1:XFD262144. Each skips a blank cell, so
// stored cells answer as the same cells laid out (part of #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { answerOn, onEmpty } from "./oversizedSheets.ts";
import { generatedSheet, huge, storedAgreesWithLaidOut, type Cell } from "./oversizedEquivalence.ts";

const VALUES: Cell[] = [1, 2, 2.5, -3, 4, true, false, "x", { v: '=""' }, { v: "=2*3" }, null];
const WEIGHTS: Cell[] = [1, 2, 0.5, 3, 4, null, "w"];
const LABELS: Cell[] = ["east", "west", "East", 1, null];
// As many cells as S!A1:XFD262144 in another shape, so only its rows and columns tell the two apart.
const SAME_COUNT_OTHER_SHAPE = "S!A1:LCB524288";
const BASE_SEED = 748;
const SEEDS = 30;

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
      `=AVERAGE.WEIGHTED(@,${SAME_COUNT_OTHER_SHAPE})`,
      `=COUNTUNIQUEIFS(@,${SAME_COUNT_OTHER_SHAPE},"x")`,
      `=META.ANALYSIS(@,${SAME_COUNT_OTHER_SHAPE})`,
      `=META.ANALYSIS(@,@,"dl",${SAME_COUNT_OTHER_SHAPE})`,
    ].forEach((formula) => assert.deepEqual(onEmpty(formula), VALUE_ERROR.code, formula));
  });
});

describe("the weighted statistics, the A functions and the unique counts on a reference too large to lay out, holding cells (part of #748)", () => {
  // The rule is that stored cells read as the same cells laid out, so it is checked over generated sheets rather
  // than listed case by case.
  it("answer generated stored cells as the same cells laid out", () => {
    storedAgreesWithLaidOut(BASE_SEED, SEEDS, FORMULAS, (random) => [
      generatedSheet(random, "V", VALUES),
      generatedSheet(random, "W", WEIGHTS),
      generatedSheet(random, "L", LABELS),
    ]);
  });

  // A spill's "" is a filled cell the A functions count as 0, though the stored cells keep no "" for it.
  it("counts a spilled empty text as 0, as the same cells laid out do", () => {
    const spilled: SheetData[] = [{ name: "X", data: [[{ v: '={2,""}' }], [4]] }];
    ["AVERAGEA", "MINA", "VARA", "VARPA", "STDEVA", "STDEVPA"].forEach((name) =>
      assert.deepEqual(answerOn(spilled, `=${name}(${huge("X")})`), answerOn(spilled, `=${name}(X!A1:C4)`), name),
    );
    assert.deepEqual(answerOn(spilled, `=AVERAGEA(${huge("X")})`), 2);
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
