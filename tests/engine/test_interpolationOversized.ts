// FREQUENCY, weighted KDE's sample and weights, and INTERP2's and SMOOTHSPLINE's points keep a reference too large to lay out
// as its stored cells; each answered #ERROR! on S!A1:XFD262144. FREQUENCY and KDE skip a blank cell, so stored cells
// answer as the same cells laid out; points answered one by one could not be laid out either, so they answer #NUM!,
// the cap's answer, after every other check (part of #748).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, onEmpty } from "./oversizedSheets.ts";
import { generatedSheet, huge, storedAgreesWithLaidOut, type Cell } from "./oversizedEquivalence.ts";

const VALUES: Cell[] = [1, 2, 2.5, -3, 4, 7, true, "x", { v: '=""' }, null];
const WEIGHTS: Cell[] = [1, 2, 0.5, 3, 4, null, "w"];
const BASE_SEED = 748;
const SEEDS = 30;

// Each formula over the sheets V (values) and W (weights, or bins), `@` standing for a sheet's name.
const FORMULAS = [
  "ARRAYTOTEXT(FREQUENCY(@V,{0;2;5}))",
  "ARRAYTOTEXT(FREQUENCY({-3;0;1;2;4;8},@W))",
  "ARRAYTOTEXT(FREQUENCY(@V,@W))",
  "KDE(@V,2)",
  "KDE(@V,2,0.5,@W)",
  'KDE(@V,1,"silverman",@V)',
];

const GRID = "{1,2},{1;2},{1,2;3,4}";
// Stored references against S!A1:XFD262144: as many cells in another shape, and as many columns with one more row.
const SAME_SIZE_OTHER_SHAPE = "S!A1:LCB524288";
const ONE_MORE_ROW = "S!A1:XFD262145";

describe("FREQUENCY, KDE, INTERP2 and SMOOTHSPLINE on an empty reference too large to lay out (part of #748)", () => {
  it("reads no value from its blank cells", () => {
    assert.deepEqual(onEmpty("=ARRAYTOTEXT(FREQUENCY(@,{1;2}))"), "0, 0, 0");
    assert.deepEqual(onEmpty("=ARRAYTOTEXT(FREQUENCY({1;2;3},@))"), "3");
    assert.deepEqual(onEmpty("=KDE(@,5,0.5,@)"), DIV_ZERO_ERROR.code);
  });

  it("answers KDE's #VALUE! for weights of another size", () => {
    assert.deepEqual(onEmpty("=KDE(@,5,0.5,{1})"), VALUE_ERROR.code);
    assert.deepEqual(onEmpty("=KDE({1;2;3},5,0.5,@)"), VALUE_ERROR.code);
    assert.deepEqual(onEmpty(`=KDE(@,5,0.5,${ONE_MORE_ROW})`), VALUE_ERROR.code);
  });

  it("pairs KDE's stored sides by size, in reading order, whatever their shapes", () => {
    const sheets: SheetData[] = [{ name: "S", data: [[1, 2]] }];
    const [stored, written] = valuesOn(sheets, [`=KDE(S!A1:XFD262144,1,0.5,${SAME_SIZE_OTHER_SHAPE})`, "=KDE({1,2},1,0.5,{1,2})"]);
    assert.deepEqual(stored, written);
  });

  it("answers KDE's first error cell before a size that does not match", () => {
    assert.deepEqual(
      answerOn(
        [
          { name: "S", data: [] },
          { name: "E", data: [[{ v: "=1/0" }]] },
        ],
        "=KDE(S!A1:XFD262144,1,0.5,E!A1)",
      ),
      DIV_ZERO_ERROR.code,
    );
  });

  it("answers #NUM! for points too large to lay out, after every other check", () => {
    [`=INTERP2(@,1.5,${GRID})`, `=INTERP2(1.5,@,${GRID})`, `=INTERP2(@,@,${GRID})`, "=SMOOTHSPLINE(@,{1;2;3},{1;2;3})"].forEach((formula) =>
      assert.deepEqual(onEmpty(formula), NUM_ERROR.code, formula),
    );
    assert.deepEqual(onEmpty(`=INTERP2(@,{1,2},${GRID})`), NA_ERROR.code);
    assert.deepEqual(onEmpty(`=INTERP2(@,{1,2},${GRID},"bad")`), NA_ERROR.code);
    [SAME_SIZE_OTHER_SHAPE, ONE_MORE_ROW].forEach((other) => assert.deepEqual(onEmpty(`=INTERP2(@,${other},${GRID})`), NA_ERROR.code, other));
    assert.deepEqual(onEmpty(`=INTERP2(@,1.5,${GRID},"bad")`), VALUE_ERROR.code);
    assert.deepEqual(onEmpty("=SMOOTHSPLINE(@,{1;2;3},{1;2})"), NA_ERROR.code);
  });
});

describe("FREQUENCY and KDE on a reference too large to lay out, holding cells (part of #748)", () => {
  // The rule is that stored cells read as the same cells laid out, so it is checked over generated sheets rather
  // than listed case by case.
  it("answer generated stored cells as the same cells laid out", () => {
    storedAgreesWithLaidOut(BASE_SEED, SEEDS, FORMULAS, (random) => [generatedSheet(random, "V", VALUES), generatedSheet(random, "W", WEIGHTS)]);
  });

  it("answers the first error cell, values before weights", () => {
    const sheets: SheetData[] = [
      { name: "V", data: [[1, { v: "=NA()" }]] },
      { name: "W", data: [[{ v: "=1/0" }, 1]] },
    ];
    assert.deepEqual(answerOn(sheets, `=KDE(${huge("V")},1,0.5,${huge("W")})`), NA_ERROR.code);
    assert.deepEqual(answerOn(sheets, `=KDE(${huge("W")},1,0.5,${huge("V")})`), DIV_ZERO_ERROR.code);
  });

  it("reads stored bins of errors among blank places as bins holding no number", () => {
    const bins: SheetData = { name: "W", data: [[{ v: "=NA()" }]] };
    const [stored, written] = valuesOn([bins], [`=ARRAYTOTEXT(FREQUENCY({1;2;3},${huge("W")}))`, "=ARRAYTOTEXT(FREQUENCY({1;2;3},W!A1:A2))"]);
    assert.deepEqual(stored, written);
    assert.deepEqual(stored, "3");
  });
});
