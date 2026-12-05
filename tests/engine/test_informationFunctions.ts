// Excel's information functions (#211): ISNUMBER, ISTEXT, ISBLANK, ISERROR, ISNA, NA, TYPE, … were
// missing, so a formula calling one was #NAME?. A blank cell reads as 0, but is neither a number
// nor text here; an error is what the IS functions look at, so it is not their answer.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  asNumberOrZero,
  asTextOrEmpty,
  errorTypeNumber,
  hasParity,
  isAnyError,
  isBlankValue,
  isErrorOtherThanNotAvailable,
  isLogicalValue,
  isNotAvailable,
  isNumberValue,
  isTextValue,
  typeNumber,
  type InspectedValue,
} from "../../src/engine/functions/information-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";

const value = (cell: CellValue): InspectedValue => ({ kind: "value", value: cell });
const BLANK: InspectedValue = { kind: "blank" };
const TABLE: InspectedValue = { kind: "table" };
const SAMPLES: InspectedValue[] = [value(1), value(0), value("x"), value(""), value("#N/A"), value(true), value(NA_ERROR), value(DIV_ZERO_ERROR), BLANK, TABLE];

describe("information-math: the kind of a value", () => {
  it("tells numbers, text, logical values and blanks apart", () => {
    assert.deepEqual(SAMPLES.map(isNumberValue), [true, true, false, false, false, false, false, false, false, false]);
    assert.deepEqual(SAMPLES.map(isTextValue), [false, false, true, true, true, false, false, false, false, false]);
    assert.deepEqual(SAMPLES.map(isLogicalValue), [false, false, false, false, false, true, false, false, false, false]);
    assert.deepEqual(SAMPLES.map(isBlankValue), [false, false, false, false, false, false, false, false, true, false]);
  });

  it("tells error values apart, and text that only spells one is not one", () => {
    assert.deepEqual(SAMPLES.map(isAnyError), [false, false, false, false, false, false, true, true, false, false]);
    assert.deepEqual(SAMPLES.map(isNotAvailable), [false, false, false, false, false, false, true, false, false, false]);
    assert.deepEqual(SAMPLES.map(isErrorOtherThanNotAvailable), [false, false, false, false, false, false, false, true, false, false]);
  });

  it("numbers each kind for TYPE", () => {
    assert.deepEqual(SAMPLES.map(typeNumber), [1, 1, 2, 2, 2, 4, 16, 16, 1, 64]);
  });
});

describe("information-math: ISEVEN / ISODD", () => {
  it("truncates the number, the sign aside", () => {
    assert.equal(hasParity(value(4), 0, false), true);
    assert.equal(hasParity(value(-3.5), 1, false), true);
    assert.equal(hasParity(value(2.9), 0, false), true);
    assert.equal(hasParity(value("6"), 0, false), true);
    assert.equal(hasParity(BLANK, 0, false), true);
  });

  it("is #VALUE! for text, a logical value or a table, and keeps an error", () => {
    assert.equal(hasParity(value("x"), 0, false), VALUE_ERROR);
    assert.equal(hasParity(value(true), 1, false), VALUE_ERROR);
    assert.equal(hasParity(TABLE, 0, false), VALUE_ERROR);
    assert.equal(hasParity(value(NA_ERROR), 0, false), NA_ERROR);
  });
});

describe("information-math: N, T and ERROR.TYPE", () => {
  it("N reads a number or a logical value, keeps an error, and is 0 otherwise", () => {
    assert.deepEqual([value(7), value(true), value(false), value("9"), BLANK, TABLE].map(asNumberOrZero), [7, 1, 0, 0, 0, 0]);
    assert.equal(asNumberOrZero(value(DIV_ZERO_ERROR)), DIV_ZERO_ERROR);
  });

  it("T keeps text and an error, and is empty text otherwise", () => {
    assert.deepEqual([value("a"), value(1), value(true), BLANK].map(asTextOrEmpty), ["a", "", "", ""]);
    assert.equal(asTextOrEmpty(value(NA_ERROR)), NA_ERROR);
  });

  it("ERROR.TYPE numbers an error and is #N/A for anything else", () => {
    assert.equal(errorTypeNumber(value(DIV_ZERO_ERROR)), 2);
    assert.equal(errorTypeNumber(value(NA_ERROR)), 7);
    assert.equal(errorTypeNumber(value("#N/A")), NA_ERROR);
    assert.equal(errorTypeNumber(BLANK), NA_ERROR);
  });
});

describe("information functions in a sheet", () => {
  const rows = [[1, "x", "", true, "=1/0", "=NA()"]];

  it("reads cells, a blank one included", () => {
    assert.equal(valueBelow(rows, "=ISNUMBER(A1)"), true);
    assert.equal(valueBelow(rows, "=ISNUMBER(C1)"), false);
    assert.equal(valueBelow(rows, "=ISTEXT(B1)"), true);
    assert.equal(valueBelow(rows, "=ISBLANK(C1)"), true);
    assert.equal(valueBelow(rows, "=ISBLANK(A1)"), false);
    assert.equal(valueBelow(rows, "=ISLOGICAL(D1)"), true);
    assert.equal(valueBelow(rows, "=TYPE(B1)"), 2);
  });

  it("answers about an error instead of with it", () => {
    assert.equal(valueBelow(rows, "=ISERROR(E1)"), true);
    assert.equal(valueBelow(rows, "=ISERROR(1/0)"), true);
    assert.equal(valueBelow(rows, "=ISERROR(NOSUCHFUNCTION(1))"), true);
    assert.equal(valueBelow(rows, "=ISERR(F1)"), false);
    assert.equal(valueBelow(rows, "=ISNA(F1)"), true);
    assert.equal(valueBelow(rows, "=ISNA(MATCH(9,A1:A1,0))"), true);
    assert.equal(valueBelow(rows, "=ERROR.TYPE(E1)"), 2);
    assert.equal(valueBelow(rows, "=TYPE(E1)"), 16);
  });

  it("gives NA() as the #N/A error, which IFERROR and IFNA catch", () => {
    assert.equal(valueBelow(rows, "=NA()"), "#N/A");
    assert.equal(valueBelow(rows, '=IFNA(NA(),"none")'), "none");
    assert.equal(valueBelow(rows, '=IF(ISNUMBER(A1),"n","t")'), "n");
  });

  it("calls a table TYPE 64", () => {
    assert.equal(valueBelow(rows, "=TYPE(A1:B1)"), 64);
    assert.equal(valueBelow(rows, "=TYPE({1,2})"), 64);
    assert.equal(valueBelow(rows, "=TYPE({1})"), 64);
    assert.equal(valueBelow(rows, "=TYPE(A1:A1)"), 1);
  });
});
