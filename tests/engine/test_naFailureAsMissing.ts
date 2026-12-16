// A calculation in the table argument of a function that reads #N/A as missing, failing with #N/A, is a missing
// value, as a written NA() is; a calculation failing with any other error stays the answer.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { FormulaError, divZeroError } from "../../src/engine/formulaError.ts";
import { naFailureAsMissing } from "../../src/engine/functions/naFailureAsMissing.ts";
import { NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const throwing = (failure: unknown) => (): never => {
  throw failure;
};

describe("naFailureAsMissing", () => {
  it("answers the table the read gives", () => {
    assert.deepEqual(
      naFailureAsMissing(() => [
        [1, "a"],
        [NA_ERROR, ""],
      ]),
      [
        [1, "a"],
        [NA_ERROR, ""],
      ],
    );
  });

  it("answers one #N/A cell for a calculation failing with #N/A", () => {
    assert.deepEqual(naFailureAsMissing(throwing(new FormulaError("unknown", "#N/A"))), [[NA_ERROR]]);
  });

  it("rethrows any other failure", () => {
    const divZero = divZeroError();
    assert.throws(
      () => naFailureAsMissing(throwing(divZero)),
      (thrown) => thrown === divZero,
    );
    const plain = new Error("#N/A");
    assert.throws(
      () => naFailureAsMissing(throwing(plain)),
      (thrown) => thrown === plain,
    );
  });
});

const READERS = [
  "FILLNA(@, 0)",
  'FILLNA(@, "ffill")',
  "INTERPOLATE(@)",
  "DROPNA(@)",
  'DROPNA(@, , "all")',
  "IMPUTE(@)",
  // A later argument's error is met only once the table has been read.
  "FILLNA(@, 0, 1/0)",
  "INTERPOLATE(@, 1/0)",
  'DROPNA(@, , "bad")',
  'IMPUTE(@, "bad")',
];
const CALCULATED_NA = ["NA()+1", "NA()*2", "-NA()", "SQRT(NA())", "ABS(NA())", 'NA()&""', "NA()+1/0"];
const answerOf = (reader: string, argument: string) => spilledBeside(`=${reader.replace("@", argument)}`, [[1]]);

describe("a calculated #N/A read as missing", () => {
  it("answers as a written NA() does", () => {
    READERS.forEach((reader) =>
      CALCULATED_NA.forEach((argument) => assert.deepEqual(answerOf(reader, argument), answerOf(reader, "NA()"), `${reader} ${argument}`)),
    );
  });

  it("fills a calculated #N/A that main answered as the function's error", () => {
    assert.deepEqual(answerOf("FILLNA(@, 0)", "NA()+1"), [[0]]);
    assert.deepEqual(answerOf("IMPUTE(@)", "NA()+1"), []);
    assert.deepEqual(answerOf("DROPNA(@)", "NA()+1"), [["#CALC!"]]);
    assert.deepEqual(answerOf("INTERPOLATE(@, 1/0)", "NA()+1"), [["#DIV/0!"]]);
  });

  it("leaves a reader that does not take #N/A as missing as it was: DUPLICATED answers a calculation failing with #N/A", () => {
    assert.deepEqual(answerOf("DUPLICATED(@)", "NA()+1"), [["#N/A"]]);
  });

  it("reads it as missing in a series function sharing the line reader, SHIFT among them (#218)", () => {
    assert.deepEqual(answerOf("SHIFT(@, 1, 9)", "NA()+1"), answerOf("SHIFT(@, 1, 9)", "NA()"));
    assert.deepEqual(answerOf("SHIFT(@, 1, 9)", "NA()+1"), [[9]]);
  });

  it("keeps a calculation failing with any other error as the answer", () => {
    READERS.forEach((reader) => {
      assert.deepEqual(answerOf(reader, "1/0"), [["#DIV/0!"]], reader);
      assert.deepEqual(answerOf(reader, "SQRT(-1)+1"), [["#NUM!"]], reader);
      assert.deepEqual(answerOf(reader, "Nope!A1+1"), [["#REF!"]], reader);
    });
  });
});
