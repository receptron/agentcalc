// The table readers (the count tables of FISHER.TEST, MCNEMAR.TEST, CHISQ.CONTINGENCY, COCHRANQ.TEST, TREND.TEST,
// MANTELHAENSZEL.TEST and their kin; PROPORTIONS.ZTEST's counts; the reliability and agreement statistics) keep a
// reference too large to lay out as its stored cells: each answered #ERROR! on S!A1:XFD262144. The first error cell
// is the answer, then the refusal the table's shape implies, then a blank place's (#722).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, onEmpty } from "./oversizedSheets.ts";

// The fewest rows of a sheet's full width that are too large to lay out.
const TALL = 8193;
const HUGE_K = `K!A1:XFD${TALL}`;
const WIDTH = 16384;

// The first unit holds one rating, so only the reference's width, not its first stored unit, passes the two-rater check.
const ratings: SheetData = {
  name: "K",
  data: [
    [null, 2, null],
    [2, 2, 3],
    [null, 1, 1],
    [3, null, 3],
    [1, 1, 2],
  ],
};

describe("the table readers on a reference too large to lay out, on an empty sheet (#722)", () => {
  it("answers the refusal the table's shape or its blank places imply", () => {
    const expected: [string, string][] = [
      ["=COCHRANQ.TEST(@)", VALUE_ERROR.code],
      ["=TREND.TEST(@)", VALUE_ERROR.code],
      ["=TREND.TEST({1,2;3,4},@)", VALUE_ERROR.code],
      ["=MANTELHAENSZEL.TEST(@)", NA_ERROR.code],
      ["=CHISQ.CONTINGENCY(@)", VALUE_ERROR.code],
      ["=CRAMERS.V(@)", VALUE_ERROR.code],
      ["=FISHER.TEST(@)", NA_ERROR.code],
      ["=MCNEMAR.TEST(@)", NA_ERROR.code],
      ["=ODDSRATIO(@)", NA_ERROR.code],
      ["=BARNARD.TEST(@)", NA_ERROR.code],
      ["=PROPORTIONS.ZTEST(@,{10,20})", NA_ERROR.code],
      ["=PROPORTIONS.ZTEST({1,2},@)", NA_ERROR.code],
      ["=CRONBACH.ALPHA(@)", NA_ERROR.code],
      ["=ICC(@)", NA_ERROR.code],
      ["=FLEISS.KAPPA(@)", NA_ERROR.code],
      ['=FLEISS.KAPPA(@,"fleiss",TRUE)', NA_ERROR.code],
      ["=KRIPPENDORFF.ALPHA(@)", NA_ERROR.code],
      ["=KENDALL.W(@)", NA_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onEmpty(formula), answer, formula));
  });
});

describe("the table readers on a reference too large to lay out, holding cells (#722)", () => {
  it("rate the stored units as the same cells inside the sheet rate them", () => {
    const formulas = (block: string): string[] => [`=KRIPPENDORFF.ALPHA(${block})`, `=KRIPPENDORFF.ALPHA(${block},"interval")`];
    const [huge, inside] = [formulas(HUGE_K), formulas("K!A1:C5")];
    const answers = valuesOn([ratings], [...huge, ...inside]);
    huge.forEach((formula, index) => {
      assert.equal(typeof answers[index], "number", formula);
      assert.equal(answers[index], answers[huge.length + index], formula);
    });
  });

  it("answer #NUM! for a complete row, which carries the table's width past the layout cap", () => {
    const fullRow: SheetData = { name: "K", data: [Array.from({ length: WIDTH }, () => 1)] };
    [`=KENDALL.W(${HUGE_K})`, `=CRONBACH.ALPHA(${HUGE_K})`, `=FLEISS.KAPPA(${HUGE_K})`].forEach((formula) =>
      assert.deepEqual(answerOn([fullRow], formula), NUM_ERROR.code, formula),
    );
  });

  it("answer #VALUE! for a count table holding text or a table of counts with blank places", () => {
    const text: SheetData = { name: "K", data: [[1, "x"]] };
    assert.deepEqual(answerOn([text], `=FLEISS.KAPPA(${HUGE_K},"fleiss",TRUE)`), VALUE_ERROR.code);
    assert.deepEqual(answerOn([ratings], `=CHISQ.CONTINGENCY(${HUGE_K})`), VALUE_ERROR.code);
    assert.deepEqual(answerOn([ratings], `=MANTELHAENSZEL.TEST(${HUGE_K})`), NA_ERROR.code);
  });

  it("keep no labels row as complete when its stored ratings fall short of the reference's width", () => {
    assert.deepEqual(answerOn([ratings], `=FLEISS.KAPPA(${HUGE_K})`), NA_ERROR.code);
  });

  it("answer the first error cell in reading order, before the shape", () => {
    const errors: SheetData = { name: "K", data: [[1, 2, { v: "=1/0" }], [{ v: "=NA()" }]] };
    const formulas = [
      `=FISHER.TEST(${HUGE_K})`,
      `=MANTELHAENSZEL.TEST(${HUGE_K})`,
      `=TREND.TEST({1,2;3,4},${HUGE_K})`,
      `=PROPORTIONS.ZTEST(${HUGE_K},{10,20})`,
      `=KENDALL.W(${HUGE_K})`,
      `=FLEISS.KAPPA(${HUGE_K},"fleiss",TRUE)`,
      `=KRIPPENDORFF.ALPHA(${HUGE_K})`,
    ];
    const answers = valuesOn([errors], formulas);
    formulas.forEach((formula, index) => assert.deepEqual(answers[index], DIV_ZERO_ERROR.code, formula));
  });
});
