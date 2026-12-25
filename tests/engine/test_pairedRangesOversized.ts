// The paired-range readers (CORREL, SLOPE, STEYX, the covariances, FORECAST, the rank correlations, PROB, ENTROPY's
// pairs, the robust slopes and the pairing sums) keep a reference too large to lay out as its stored cells: each
// answered #ERROR! on S!A1:XFD262144. The pairing's checks keep their order: the first error cell, then #N/A for
// lists of different sizes, then the function's own refusal of the pairs (#722).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { answerOn, BLOCK, onEmpty, STAGGERED_BLOCK, staggeredSheet, TALL, tallSheet } from "./oversizedSheets.ts";

// A full-width block under the layout cap with more places than V8's Map size limit (2^24).
const PAST_MAP_LIMIT = "S!A1:XFD1025";
const SAME_CELLS = `T!A1:B${TALL}`;

describe("the paired-range readers on a reference too large to lay out, on an empty sheet (#722)", () => {
  it("answers #N/A for lists of different sizes, the reference on either side", () => {
    const formulas = [
      "=CORREL(@,{1;2;3})",
      "=PEARSON({1;2;3},@)",
      "=SLOPE({1;2;3},@)",
      "=INTERCEPT(@,{1;2;3})",
      "=RSQ({1;2;3},@)",
      "=FORECAST.LINEAR(1,{1;2;3},@)",
      "=FORECAST(1,@,{1;2;3})",
      "=STEYX({1;2;3},@)",
      "=COVARIANCE.P(@,{1;2;3})",
      "=COVARIANCE.S({1;2;3},@)",
      "=COVAR(@,{1;2;3})",
      "=SPEARMAN(@,{1;2;3})",
      "=KENDALL({1;2;3},@)",
      "=CORREL.TEST(@,{1;2;3})",
      "=PROB(@,{0.5;0.5},1)",
      "=ENTROPY({0.5;0.5},@)",
      "=THEILSLOPES(@,{1;2;3})",
      "=SIEGELSLOPES({1;2;3},@)",
      "=SUMXMY2(@,{1;2})",
    ];
    formulas.forEach((formula) => assert.deepEqual(onEmpty(formula), NA_ERROR.code, formula));
  });

  it("pairs two such references of one size, which share no number", () => {
    assert.deepEqual(onEmpty("=CORREL(@,@)"), DIV_ZERO_ERROR.code);
    assert.deepEqual(onEmpty("=SUMXMY2(@,@)"), 0);
  });

  it("pairs two laid-out references holding more places than a Map can key", () => {
    assert.deepEqual(onEmpty(`=CORREL(${PAST_MAP_LIMIT},${PAST_MAP_LIMIT})`), DIV_ZERO_ERROR.code);
  });

  it("keeps a covariance's #VALUE! for an argument naming one blank cell, after the reference before it", () => {
    assert.deepEqual(onEmpty("=COVARIANCE.S(@,S!A1)"), VALUE_ERROR.code);
    assert.deepEqual(onEmpty("=COVARIANCE.P(S!A1,@)"), VALUE_ERROR.code);
  });
});

describe("the paired-range readers on a reference too large to lay out, holding cells (#722)", () => {
  it("pair the stored cells as the same cells inside the sheet pair", () => {
    const names = ["CORREL", "SLOPE", "INTERCEPT", "RSQ", "STEYX", "COVARIANCE.S", "SUMXMY2"];
    const answers = valuesOn(
      [tallSheet()],
      names.flatMap((name) => [`=${name}(${BLOCK},${BLOCK})`, `=${name}(${SAME_CELLS},${SAME_CELLS})`]),
    );
    names.forEach((name, index) => {
      const [huge, inside] = [answers[2 * index], answers[2 * index + 1]];
      assert.equal(huge, inside, name);
      assert.equal(typeof huge, "number", name);
    });
  });

  it("pair two different references place by place, not by the order of their stored cells", () => {
    const names = ["CORREL", "SLOPE", "COVARIANCE.P", "SUMXMY2"];
    const answers = valuesOn(
      [tallSheet(), staggeredSheet()],
      names.flatMap((name) => [`=${name}(${BLOCK},${STAGGERED_BLOCK})`, `=${name}(T!A1:C${TALL},U!A1:C${TALL})`]),
    );
    names.forEach((name, index) => assert.equal(answers[2 * index], answers[2 * index + 1], name));
  });

  it("answer the first error cell in reading order, before the sizes are compared", () => {
    const sheet = tallSheet([
      [4, 3, "=NA()"],
      [2, 9, "=1/0"],
    ]);
    assert.deepEqual(answerOn([sheet], `=CORREL(${BLOCK},{1;2})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn([sheet], `=SLOPE({1;2},${BLOCK})`), DIV_ZERO_ERROR.code);
    assert.deepEqual(answerOn([sheet], `=COVARIANCE.S(${BLOCK},T!Z1)`), DIV_ZERO_ERROR.code);
  });

  it("answer the first list's error before the second's", () => {
    const sheets = [tallSheet([[9, 2, "=NA()"]]), { name: "U", data: [[1], [{ v: "=1/0" }]] }];
    assert.deepEqual(answerOn(sheets, `=CORREL(${BLOCK},U!A1:A2)`), NA_ERROR.code);
    assert.deepEqual(answerOn(sheets, `=CORREL(U!A1:A2,${BLOCK})`), DIV_ZERO_ERROR.code);
  });
});
