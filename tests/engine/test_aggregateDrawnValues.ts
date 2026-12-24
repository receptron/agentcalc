// Which AGGREGATE arguments are taken as drawn values, and how such a value is handed to functions 1–13. A workbook
// function counts as drawing: the predicate cannot tell, and what it answers is a value.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
// The built-ins are registered when the engine loads, and the predicate asks the registry about each call.
import "../../src/engine/index.ts";
import { drawnValueHanded, isDrawnValue } from "../../src/engine/aggregateDrawnValues.ts";
import { DIV_ZERO_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";

describe("isDrawnValue", () => {
  it("takes a drawing calculation that can answer only a value", () => {
    [
      "RAND()",
      "RANDARRAY(2)",
      "SEQUENCE(3)*RAND()",
      "RANDARRAY(2)/{1,0}",
      'IF(RANDARRAY(2)>0.5,"t",1)',
      "TAKE(RANDARRAY(3),2)",
      "NOW()",
      "RANDBETWEEN(1,3)>2",
    ].forEach((text) => assert.equal(isDrawnValue(text), true, text));
  });

  it("leaves a text that draws nothing, may answer a reference, names a callback or draws a chart", () => {
    [
      "",
      "SEQUENCE(3)",
      "A1:A4",
      "RANDARRAY(2)+A1:A2",
      "IF(RAND()<0.5,A1,A2)",
      "OFFSET(A1,RANDBETWEEN(0,1),0)",
      'INDIRECT("A"&RANDBETWEEN(1,2))',
      "RANDARRAY(2)+INDEX(A1,1)",
      "MAP(RANDARRAY(2),LAMBDA(z,z))",
      "SPARKLINE(RANDARRAY(2))",
      "Sheet2!A1+RAND()",
      "(RAND(),RAND())",
      "SUM((RAND(),1))",
      "x+RAND()",
    ].forEach((text) => assert.equal(isDrawnValue(text), false, text));
  });
});

describe("drawnValueHanded", () => {
  it("writes a value's cells as one array constant, each error ahead as its own argument", () => {
    assert.deepEqual(
      drawnValueHanded(
        [
          [1, -5e-324],
          [true, 'a"b'],
        ],
        false,
      ),
      ['{1,-5e-324,TRUE,"a\\"b"}'],
    );
    assert.deepEqual(drawnValueHanded([[1, DIV_ZERO_ERROR, NA_ERROR]], false), ["#DIV/0!", "#N/A", "{1}"]);
    assert.deepEqual(drawnValueHanded(0.5, false), ["{0.5}"]);
    assert.deepEqual(drawnValueHanded(NA_ERROR, false), ["#N/A"]);
  });

  it("leaves out errors when told to, and blanks always", () => {
    assert.deepEqual(drawnValueHanded([[1, DIV_ZERO_ERROR]], true), ["{1}"]);
    assert.deepEqual(drawnValueHanded(DIV_ZERO_ERROR, true), []);
    assert.deepEqual(drawnValueHanded([[BLANK_ELEMENT, 2]], false), ["{2}"]);
    assert.deepEqual(drawnValueHanded([[BLANK_ELEMENT]], false), []);
  });
});
