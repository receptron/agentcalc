// Which cell formulas are read keeping a one-cell table, and what such a read leaves the cell (#979).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "../../src/engine/index.ts";
import { keepsCellOneCellTable, keptCellValue } from "../../src/engine/oneCellLiftFormula.ts";
import { DIV_ZERO_ERROR, NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

describe("keepsCellOneCellTable", () => {
  it("permits a formula calling only built-ins that answer alike, as written and as evaluated", () => {
    ["=SEQUENCE({2})", "=INDEX(A1:A3,SORT(0.8)<0.5)", "=1+2", "=A1", '="RAND()"', "=MAKEARRAY(2,1,LAMBDA(i,j,i))"].forEach((formula) =>
      assert.equal(keepsCellOneCellTable(formula, formula), true, formula),
    );
  });

  it("refuses a formula drawing, sampling or reading the clock, or calling a workbook's own function", () => {
    ["=SEQUENCE(RANDARRAY(1)*2+1)", "=SEQUENCE({2})+RAND()", "=RANDBETWEEN(1,2)", "=NOW()", "=TODAY()+{1}", "=SAMPLE({1;2},1)", "=MYFUNC({2})"].forEach(
      (formula) => assert.equal(keepsCellOneCellTable(formula, formula), false, formula),
    );
  });

  it("refuses where either form refuses, and anything not a cell's written formula", () => {
    assert.equal(keepsCellOneCellTable("=SEQUENCE({2})", "=SEQUENCE({2})+RAND()"), false);
    assert.equal(keepsCellOneCellTable("=SEQUENCE({2})+RAND()", "=SEQUENCE({2})"), false);
    assert.equal(keepsCellOneCellTable(null, "=SEQUENCE({2})"), false);
    assert.equal(keepsCellOneCellTable("", ""), true);
  });
});

describe("keptCellValue", () => {
  it("answers a read that lifted over no one-cell array as it is", () => {
    [1, "a", true, null, DIV_ZERO_ERROR, [[1]], [[1], [2]], [[NA_ERROR]], []].forEach((value) => assert.deepEqual(keptCellValue(value, false), value));
  });

  it("answers a lifted read's value as the cell holds it", () => {
    assert.equal(keptCellValue([[7]], true), 7);
    assert.equal(keptCellValue(7, true), 7);
    assert.equal(keptCellValue("", true), "");
    assert.deepEqual(keptCellValue([[1], [2]], true), [[1], [2]]);
    assert.deepEqual(keptCellValue([[1, 2], [3]], true), [
      [1, 2],
      [3, NA_ERROR],
    ]);
  });

  it("answers nothing for a lifted read answering an error, so the cell is read again", () => {
    [DIV_ZERO_ERROR, [[NA_ERROR]], [], [[]], VALUE_ERROR].forEach((value) => assert.equal(keptCellValue(value, true), undefined, JSON.stringify(value)));
  });
});
