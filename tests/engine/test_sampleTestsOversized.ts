// The sample tests (F.TEST, Z.TEST, CHISQ.TEST, T.TEST, TOST, KS.TEST against a distribution, the rank and scale tests, the normality tests, the effect
// sizes and the related-samples tests) keep a reference too large to lay out as its stored cells: each answered
// #ERROR! on S!A1:XFD262144. A sample is its numbers, read from the stored cells; a reader pairing samples by
// position pairs them place by place (#722).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, BLOCK, onEmpty, STAGGERED_BLOCK, staggeredSheet, TALL, tallSheet } from "./oversizedSheets.ts";

const INSIDE_T = `T!A1:C${TALL}`;
const INSIDE_U = `U!A1:C${TALL}`;

describe("the sample tests on a reference too large to lay out, on an empty sheet (#722)", () => {
  it("answers each test's refusal of an empty sample, or #N/A for samples of different sizes", () => {
    const expected: [string, string][] = [
      ["=F.TEST(@,{1;2;3})", DIV_ZERO_ERROR.code],
      ["=Z.TEST(@,1)", NA_ERROR.code],
      ["=CHISQ.TEST(@,{1,2;3,4})", NA_ERROR.code],
      ["=CHISQ.TEST({1,2;3,4},@)", NA_ERROR.code],
      ["=T.TEST(@,{1;2;3},2,1)", NA_ERROR.code],
      ["=T.TEST({1;2;3},@,2,2)", DIV_ZERO_ERROR.code],
      ["=MANNWHITNEY.TEST(@,{1;2;3})", DIV_ZERO_ERROR.code],
      ["=WILCOXON.TEST(@,{1;2;3})", NA_ERROR.code],
      ["=WILCOXON.TEST(@)", DIV_ZERO_ERROR.code],
      ["=KS.TEST({1;2;3},@)", DIV_ZERO_ERROR.code],
      ["=SHAPIRO.TEST(@)", DIV_ZERO_ERROR.code],
      ["=NORMAL.TEST(@)", NA_ERROR.code],
      ["=SKEW.TEST(@)", NA_ERROR.code],
      ["=KURT.TEST(@)", NA_ERROR.code],
      ["=FLIGNER.TEST(@,{1;2;3})", DIV_ZERO_ERROR.code],
      ["=MOOD.TEST(@,{1;2;3})", DIV_ZERO_ERROR.code],
      ["=ANSARI.TEST(@,{1;2;3})", DIV_ZERO_ERROR.code],
      ["=BRUNNERMUNZEL.TEST({1;2;3},@)", DIV_ZERO_ERROR.code],
      ["=COHEN.D(@,{1;2;3},TRUE)", NA_ERROR.code],
      ["=FRIEDMAN.TEST({1;2;3},@,{1;2;3})", NA_ERROR.code],
      ["=NEMENYI.TEST(@,{1;2},{1;2})", NA_ERROR.code],
      ["=TTEST.1SAMP(@,1)", DIV_ZERO_ERROR.code],
      ['=KS.TEST(@,"norm")', DIV_ZERO_ERROR.code],
      ['=KS.TEST(@,"norm",{0,1})', DIV_ZERO_ERROR.code],
      ['=KS.1SAMP(@,"norm")', DIV_ZERO_ERROR.code],
      ['=DIST.FIT(@,"norm")', DIV_ZERO_ERROR.code],
      ["=TOST(@,{1;2},-1,1,1)", NA_ERROR.code],
      ["=TOST({1;2},@,-1,1,2)", DIV_ZERO_ERROR.code],
      ["=TOST(@,{1;2},-1,1,3)", DIV_ZERO_ERROR.code],
    ];
    expected.forEach(([formula, answer]) => assert.deepEqual(onEmpty(formula), answer, formula));
  });

  it("pairs two such references of one size, which share no number", () => {
    assert.deepEqual(onEmpty("=CHISQ.TEST(@,@)"), DIV_ZERO_ERROR.code);
    assert.deepEqual(onEmpty("=T.TEST(@,@,2,1)"), DIV_ZERO_ERROR.code);
  });
});

describe("the sample tests on a reference too large to lay out, holding cells (#722)", () => {
  it("read a sample's numbers as the same cells inside the sheet give them", () => {
    const formulas = (block: string, other: string): string[] => [
      `=F.TEST(${block},${other})`,
      `=T.TEST(${block},${other},2,3)`,
      `=MANNWHITNEY.TEST(${block},${other})`,
      `=KS.TEST(${block},${other})`,
      `=SKEW.TEST(${block})`,
      `=Z.TEST(${block},100)`,
      `=KS.TEST(${block},"norm")`,
      `=INDEX(TOST(${block},${other},-1,1,2,TRUE),2,2)`,
    ];
    const [huge, inside] = [formulas(BLOCK, STAGGERED_BLOCK), formulas(INSIDE_T, INSIDE_U)];
    const answers = valuesOn([tallSheet(), staggeredSheet()], [...huge, ...inside]);
    huge.forEach((formula, index) => {
      assert.equal(typeof answers[index], "number", formula);
      assert.equal(answers[index], answers[huge.length + index], formula);
    });
  });

  it("pair two samples place by place, not by the order of their stored cells", () => {
    // The detail spill's statistic, since the p values of these samples round to zero.
    const formulas = (first: string, second: string): string[] => [
      `=INDEX(T.TEST(${first},${second},2,1,TRUE),1,2)`,
      `=INDEX(WILCOXON.TEST(${first},${second},"two-sided",TRUE),1,2)`,
      `=COHEN.D(${first},${second},TRUE)`,
      `=INDEX(FRIEDMAN.TEST(${first},${second},${first},TRUE),1,2)`,
      `=INDEX(TOST(${first},${second},-1,1,1,TRUE),2,2)`,
    ];
    const [huge, inside] = [formulas(BLOCK, STAGGERED_BLOCK), formulas(INSIDE_T, INSIDE_U)];
    const answers = valuesOn([tallSheet(), staggeredSheet()], [...huge, ...inside]);
    huge.forEach((formula, index) => {
      assert.equal(typeof answers[index], "number", formula);
      assert.equal(answers[index], answers[huge.length + index], formula);
    });
  });

  it("pair a table's cells by place where its stored cells hold fewer values than the other's", () => {
    // U stores a 0 beside T's first value, so the stored values alone are three against two.
    const sheets: SheetData[] = [
      { name: "T", data: [[2], [4]] },
      { name: "U", data: [[2, 0], [4]] },
    ];
    const formulas = (first: string, second: string): string[] => [`=CHISQ.TEST(${first},${second})`, `=INDEX(NEMENYI.TEST(${first},${second},${first}),2,3)`];
    const [huge, inside] = [formulas("T!A1:XFD262144", "U!A1:XFD262144"), formulas("T!A1:B2", "U!A1:B2")];
    const answers = valuesOn(sheets, [...huge, ...inside]);
    huge.forEach((formula, index) => {
      assert.equal(typeof answers[index], "number", formula);
      assert.equal(answers[index], answers[huge.length + index], formula);
    });
  });

  it("answer the first error cell in reading order", () => {
    const sheet = tallSheet([
      [4, 3, "=NA()"],
      [2, 9, "=1/0"],
    ]);
    [`=F.TEST(${BLOCK},{1;2;3})`, `=CHISQ.TEST({1;2},${BLOCK})`, `=T.TEST({1;2},${BLOCK},2,1)`, `=SHAPIRO.TEST(${BLOCK})`].forEach((formula) =>
      assert.deepEqual(answerOn([sheet], formula), DIV_ZERO_ERROR.code, formula),
    );
  });
});
