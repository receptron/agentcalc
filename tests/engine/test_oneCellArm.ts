import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isCellOnSheet, pickedCell, picksOneCell } from "../../src/engine/oneCellArm.ts";

// A count past what a double holds, which Number reads as Infinity.
const OVERFLOWING = "9".repeat(310);

// A TAKE or DROP slice, even one answering one cell.
const SLICES = ["TAKE(A1:A2,1)", "TAKE(A1:A5,-1)", "TAKE(A1:C2,1,1)", "TAKE(A1:A1,9)", "TAKE(B2,1)", "DROP(A1:A5,4)", "DROP(A1:B2,1,1)", "DROP(A1:A2,1)"];

// A value, a table, a position past the reference or not a whole number written as such, a bracketed source, another
// sheet, a cell past the grid and any slice.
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
  "INDEX(A1:C2,1,0)",
  "INDEX(A1:C2,1,4)",
  "INDEX(A1:C2,1,1,1)",
  "INDEX(A1:A5,1+0)",
  "INDEX(A1:A5)",
  "SUM(A1)",
  "INDEX(T!A1:A5,1)",
  "IF(TRUE,A1)",
  "INDEX(A1:B2,3,1)",
  "INDEX((A1:A5),1)",
  "(A1)",
  "(INDEX(A1:A5,1))",
  " ( INDEX(A1:A5,1) ) ",
  "INDEX(A1:A2,-1)",
  "INDEX(A1:B2,-1,1)",
  "INDEX(A1:B2,1,-1)",
  "INDEX(A1:A5,1.5)",
  "INDEX(A1:A5,+1)",
  "INDEX(A1:B2,1,+1)",
  "INDEX(A1:B2,+1,1)",
  `INDEX(A1:A1,${OVERFLOWING})`,
  `INDEX(A1:B1,1,${OVERFLOWING})`,
  "INDEX(A1:A1,9007199254740992)",
  "INDEX(A1:B1,1,9007199254740992)",
  ...SLICES,
];

describe("picksOneCell", () => {
  it("accepts a cell on the sheet, and an INDEX of one reference at literal positions answering one cell", () => {
    ["A1", "$B$2", " A1 ", "XFD1048576", "INDEX(A1:C2,1,1)", "INDEX(A1:C2,2,3)", "INDEX(A1:A5,5)", "INDEX(A1:E1,3)", "index(a1:a5,1)", "INDEX(A1,1)"].forEach(
      (text) => assert.equal(picksOneCell(text), true, text),
    );
  });

  it("refuses a value, a table, a position past the reference, a calculated position, another sheet, a cell past the grid, a slice and a bracketed argument", () => {
    REFUSED.forEach((text) => assert.equal(picksOneCell(text), false, text));
  });
});

describe("pickedCell", () => {
  it("names the cell each INDEX picks, rows and columns counted from zero", () => {
    const picks: readonly (readonly [string, number, number])[] = [
      ["$B$2", 1, 1],
      ["INDEX(B2,1)", 1, 1],
      ["INDEX(B2:D4,2,3)", 2, 3],
      ["INDEX(B2:D4,3,1)", 3, 1],
      ["INDEX(B2:B4,3)", 3, 1],
      ["INDEX(B2:D2,3)", 1, 3],
    ];
    picks.forEach(([text, row, col]) => assert.deepEqual(pickedCell(text), { row, col }, text));
  });

  it("names none where the text picks no cell or several", () => {
    ["A1:A2", "TAKE(A1:A5,2)", "TAKE(B2,1)", "7", ""].forEach((text) => assert.equal(pickedCell(text), null, text));
  });
});

describe("isCellOnSheet", () => {
  it("accepts one plain cell inside the grid and refuses a bracketed cell, a range, a cell past the grid and a sheet", () => {
    ["A1", "$B$2", "XFD1048576"].forEach((text) => assert.equal(isCellOnSheet(text), true, text));
    ["(A1)", "A1:A2", "XFE1", "A1048577", "A0", "T!A1", ""].forEach((text) => assert.equal(isCellOnSheet(text), false, text));
  });
});
