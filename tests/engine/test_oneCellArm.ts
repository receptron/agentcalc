import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pickedCell, picksOneCell, takenSource } from "../../src/engine/oneCellArm.ts";

// A count past what a double holds, which Number reads as Infinity.
const OVERFLOWING = "9".repeat(310);

// A value, a table, a position past the reference or not a whole number written as such, a bracketed source, another
// sheet and a cell past the grid.
const REFUSED = [
  "",
  "7",
  "TRUE",
  "A1:A2",
  "XFE1",
  "A1048577",
  "A0",
  "T!A1",
  "INDEX(A1:C2,1)",
  "INDEX(A1:A5,6)",
  "INDEX(A1:A5,0)",
  "INDEX(A1:C2,0,1)",
  "INDEX(A1:C2,1,4)",
  "INDEX(A1:C2,1,1,1)",
  "INDEX(A1:A5,1+0)",
  "TAKE(A1:A5,2)",
  "TAKE(A1:C2,1)",
  "TAKE(A1:A5,0)",
  "TAKE(A1:A5,1,0)",
  "DROP(A1:A5,3)",
  "DROP(A1:A5,5)",
  "DROP(A1:C2,1)",
  "SUM(A1)",
  "INDEX(T!A1:A5,1)",
  "IF(TRUE,A1)",
  "INDEX(A1:B2,3,1)",
  "TAKE(A1:C2,1,2)",
  "DROP(A1:C2,1,1)",
  "TAKE((A1:A5),1)",
  "DROP((A1:A5),-4)",
  "INDEX((A1:A5),1)",
  "DROP(A1:A1,0)",
  "DROP(A1:A2,1,0)",
  "INDEX(A1:A2,-1)",
  "INDEX(A1:B2,-1,1)",
  "INDEX(A1:B2,1,-1)",
  "INDEX(A1:A5,1.5)",
  "TAKE(A1:A1,+1)",
  `TAKE(A1:A1,${OVERFLOWING})`,
  `TAKE(A1:A2,1,${OVERFLOWING})`,
  "TAKE(A1:A1,9007199254740992)",
  "TAKE(A1:A2,1,9007199254740992)",
];

describe("picksOneCell", () => {
  it("accepts a cell on the sheet, and an INDEX, TAKE or DROP of one reference at literal positions answering one cell", () => {
    [
      "A1",
      "$B$2",
      " (A1) ",
      "XFD1048576",
      "INDEX(A1:C2,1,1)",
      "INDEX(A1:C2,2,3)",
      "INDEX(A1:A5,5)",
      "INDEX(A1:E1,3)",
      "index(a1:a5,1)",
      "TAKE(A1:A2,1)",
      "TAKE(A1:A5,-1)",
      "TAKE(A1:C2,1,1)",
      "TAKE(A1:C2,-1,-1)",
      "TAKE(A1:A1,9)",
      "DROP(A1:A5,4)",
      "DROP(A1:B2,1,1)",
      "DROP(A1:A2,1)",
    ].forEach((text) => assert.equal(picksOneCell(text), true, text));
  });

  it("refuses a value, a table, a position past the reference, a calculated position, another sheet and a cell past the grid", () => {
    REFUSED.forEach((text) => assert.equal(picksOneCell(text), false, text));
  });
});

describe("pickedCell", () => {
  it("names the cell each slice keeps, rows and columns counted from zero", () => {
    const picks: readonly (readonly [string, number, number])[] = [
      ["$B$2", 1, 1],
      ["INDEX(B2,1)", 1, 1],
      ["TAKE(B2,1)", 1, 1],
      ["TAKE(B2:D4,-1,1)", 3, 1],
      ["DROP(B2:B3,1)", 2, 1],
      ["INDEX(B2:D4,2,3)", 2, 3],
      ["INDEX(B2:B4,3)", 3, 1],
      ["INDEX(B2:D2,3)", 1, 3],
      ["TAKE(B2:B4,1)", 1, 1],
      ["TAKE(B2:B4,-1)", 3, 1],
      ["TAKE(B2:D4,-1,-1)", 3, 3],
      ["TAKE(B2:D4,1,-1)", 1, 3],
      ["DROP(B2:B4,2)", 3, 1],
      ["DROP(B2:B4,-2)", 1, 1],
      ["DROP(B2:D4,2,-2)", 3, 1],
      ["DROP(B2:D4,-2,2)", 1, 3],
    ];
    picks.forEach(([text, row, col]) => assert.deepEqual(pickedCell(text), { row, col }, text));
  });

  it("names none where the text picks no cell or several", () => {
    ["A1:A2", "TAKE(A1:A5,2)", "7", ""].forEach((text) => assert.equal(pickedCell(text), null, text));
  });
});

describe("takenSource", () => {
  it("names a TAKE's or DROP's source and none for a cell, an INDEX or anything else", () => {
    assert.deepEqual(takenSource("(TAKE(B2:C3,1,1))"), [{ firstRow: 1, firstCol: 1, lastRow: 2, lastCol: 2 }]);
    assert.deepEqual(takenSource("DROP(A1:A5,4)"), [{ firstRow: 0, firstCol: 0, lastRow: 4, lastCol: 0 }]);
    ["A1", "INDEX(A1:A5,1)", "SUM(A1:A2)", "TAKE(T!A1:A2,1)", ""].forEach((text) => assert.deepEqual(takenSource(text), [], text));
  });
});
