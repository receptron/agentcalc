// A bracketed part answers as the same text unbracketed does. A lone reference in brackets came
// back as its quoted text (`=(A1)` was `("hi")`), and a `:` inside a literal made a bracketed
// part look like a range, so it was never calculated (`=("x"<>"C:")` came back as its text).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";

describe("a reference in brackets", () => {
  it("is the cell's value, as without them", () => {
    assert.equal(valueBelow([["hi"]], "=(A1)"), "hi");
    assert.equal(valueBelow([["hi"]], "=(( A1 ))"), "hi");
    assert.equal(valueBelow([["hi"]], "=LEN((A1))"), 2);
    assert.equal(valueBelow([["hi"]], "=UPPER((A1))"), "HI");
    assert.equal(valueBelow([[5]], "=(A1)"), 5);
    assert.equal(valueBelow([["hi"]], '=(A1)&"!"'), "hi!");
  });

  it("is a blank cell's 0 and an error cell's error", () => {
    assert.equal(valueBelow([[""]], "=(A1)+1"), 1);
    assert.equal(valueBelow([["=1/0"]], "=(A1)"), "#DIV/0!");
    assert.equal(valueBelow([["=1/0"]], "=COUNTA((A1))"), 1);
  });

  it("spills a range, as without them", () => {
    assert.deepEqual(spilledBeside("=(A1:B1)", [["hi", 5]]), [["hi", 5]]);
    assert.deepEqual(spilledBeside("=((A1:B1))", [["hi", 5]]), [["hi", 5]]);
    assert.equal(valueBelow([["hi", 5]], "=SUM((A1:B1))"), 5);
  });
});

describe("a bracketed part with a ':' inside a literal", () => {
  it("is calculated", () => {
    assert.equal(formulaValue('=("x"<>"C:")'), true);
    assert.equal(formulaValue('=("a:b"="a:b")'), true);
    assert.equal(formulaValue('=("a:b")&"!"'), "a:b!");
    assert.equal(formulaValue('=SUM((1<>"a:b"))'), 1);
  });

  it("answers the error the expression gives", () => {
    assert.equal(formulaValue('=("C:")*2'), "#VALUE!");
    assert.equal(formulaValue('=1+("a:b")'), "#VALUE!");
  });

  it("still reads a range in brackets as a range", () => {
    assert.equal(valueBelow([[2, 3]], "=SUM((A1:B1))*2"), 10);
  });
});
