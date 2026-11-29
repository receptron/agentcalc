// INDEX's 0 position (#227): a whole row or column, which spills, where it was #REF!. With the
// column left out a one-row range reads its position as the column; a position that is text
// and not a number is #VALUE!. ROWS / COLUMNS of a call answering one error answer that error.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside, valueBelow } from "./formulaAnswers.ts";

const GRID = [
  [1, 2, 3],
  [4, 5, 6],
];

describe("INDEX with a 0 position", () => {
  it("answers the whole column or row, which other functions read as a range", () => {
    assert.equal(valueBelow(GRID, "=SUM(INDEX(A1:C2,0,2))"), 7);
    assert.equal(valueBelow(GRID, "=SUM(INDEX(A1:C2,2,0))"), 15);
    assert.equal(valueBelow(GRID, "=SUM(INDEX(A1:C2,0,0))"), 21);
    assert.equal(valueBelow(GRID, "=ROWS(INDEX(A1:C2,0,2))"), 2);
    assert.equal(valueBelow(GRID, "=COLUMNS(INDEX(A1:C2,2,0))"), 3);
  });

  it("spills the line from the formula's cell", () => {
    assert.deepEqual(spilledBeside("=INDEX(A1:C2,0,3)", GRID), [[3], [6]]);
    assert.deepEqual(spilledBeside("=INDEX(A1:C2,1,0)", GRID), [[1, 2, 3]]);
  });

  it("still answers one cell for positions inside the range, and #REF! outside", () => {
    assert.equal(valueBelow(GRID, "=INDEX(A1:C2,2,3)"), 6);
    assert.equal(valueBelow(GRID, "=INDEX(A1:C2,2,3)*2"), 12);
    assert.equal(valueBelow(GRID, "=INDEX(A1:C2,3,1)"), "#REF!");
    assert.equal(valueBelow(GRID, '=IF(INDEX(A1:A2,5)>2,"big","small")'), "#REF!");
  });
});

describe("INDEX positions", () => {
  it("reads the one position of a one-row range as its column", () => {
    assert.equal(valueBelow(GRID, "=INDEX(A1:C1,2)"), 2);
    assert.equal(valueBelow(GRID, "=INDEX(A1:A2,2)"), 4);
  });

  it("reads a position as a number: numeric text and TRUE count, other text is #VALUE!", () => {
    assert.equal(valueBelow(GRID, '=INDEX(A1:C2,"2",1)'), 4);
    assert.equal(valueBelow(GRID, "=INDEX(A1:C2,TRUE,2)"), 2);
    assert.equal(valueBelow(GRID, '=INDEX(A1:C2,"a",1)'), "#VALUE!");
    assert.equal(valueBelow(GRID, "=INDEX(A1:C2,1/0,1)"), "#DIV/0!");
  });
});

describe("ROWS / COLUMNS of a call answering one error", () => {
  it("answer the error, and the size of anything else", () => {
    const table = [
      [1, 10],
      [2, 20],
    ];
    assert.equal(valueBelow(table, "=ROWS(XLOOKUP(9,A1:A2,B1:B2))"), "#N/A");
    assert.equal(valueBelow(table, "=COLUMNS(XLOOKUP(9,A1:A2,B1:B2))"), "#N/A");
    assert.equal(valueBelow(table, "=ROWS(XLOOKUP(2,A1:A2,B1:B2))"), 1);
    assert.equal(valueBelow(table, "=ROWS(A1:B2)"), 2);
  });
});
