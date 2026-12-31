// A LET, IFNA or IFERROR beside `:` that answers a reference holding an error answers that reference, as an IF in its
// place does: the error is read only where the range's cells are (#841). The generated check: such a call around a
// cell holding an error, or a cell holding none, beside `:`, answers as the cell written directly. Rerun with
// ERROR_RANGE_END_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { spilledBlockBeside, valueBelow } from "./formulaAnswers.ts";
import { engineValues } from "./passedReferenceSheet.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

// The issue's sheet: A1:A5 = 1..5, B3 = 1/0; the formula is written in A6.
const ISSUE_ROWS: StoredCellValue[][] = [[1], [2], [3, "=1/0"], [4], [5]];

const shownBelow = (formula: string, rows: StoredCellValue[][] = ISSUE_ROWS): unknown => {
  const answer = valueBelow(rows, formula);
  return isSpreadsheetErrorValue(answer) ? answer.code : answer;
};

/** What `formula` answers below the issue's sheet, the workbook name D referring to 1. */
function countWithName(formula: string): unknown {
  const data = [...ISSUE_ROWS, [formula]].map((row) => row.map((v) => ({ v })));
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names: [{ name: "D", scope: "workbook", refersTo: "=1" }] }]);
  return sheet?.data[ISSUE_ROWS.length]?.[0];
}

describe("a LET or catcher beside `:` answering a cell that holds an error", () => {
  it("answers the issue's formulas as the reference written", () => {
    [
      ["=ROWS(LET(x,B3,x):A5)", "=ROWS(B3:A5)"],
      ["=ROWS(A1:LET(x,B3,x))", "=ROWS(A1:B3)"],
      ["=COUNT(LET(x,B3,x):A5)", "=COUNT(B3:A5)"],
      ["=ROWS(IFNA(B3,A1):A5)", "=ROWS(B3:A5)"],
      ["=ROWS(IF(TRUE,B3):A5)", "=ROWS(B3:A5)"],
    ].forEach(([formula = "", written = ""]) => {
      assert.equal(shownBelow(formula), 3, formula);
      assert.equal(shownBelow(formula), shownBelow(written), formula);
    });
  });

  it("answers a plain first cell's caught fallback holding an error as the fallback written", () => {
    [
      ["=ROWS(IFERROR(B3,B3):A5)", "=ROWS(B3:A5)"],
      ["=ROWS(A1:IFERROR(B3,B3))", "=ROWS(A1:B3)"],
      ["=COUNT(IFNA(B3,A1):A5)", "=COUNT(B3:A5)"],
      ["=COUNT(LET(x,B3,x):A5,1)", "=COUNT(B3:A5,1)"],
      ["=ROWS(LET(x,B3,x):A5)*1", "=ROWS(B3:A5)*1"],
    ].forEach(([formula = "", written = ""]) => assert.equal(shownBelow(formula), shownBelow(written), formula));
  });

  it("answers a calculated first argument's caught fallback holding an error as the fallback written, beside a draw as before", () => {
    [
      ["=ROWS(IFNA(NA(),B3):A5)", "=ROWS(B3:A5)"],
      ["=ROWS(IFERROR(1/0,B3):A5)", "=ROWS(B3:A5)"],
      ["=COUNT(IFERROR(1/0,B3):A5)", "=COUNT(B3:A5)"],
    ].forEach(([formula = "", written = ""]) => assert.equal(shownBelow(formula), shownBelow(written), formula));
    assert.equal(shownBelow("=ROWS(IFERROR(1/0,B3):A5)"), 3);
    assert.equal(shownBelow("=ROWS(IFERROR(RAND()/0,B3):A5)"), "#DIV/0!");
    // Beside a draw the cell's formula permits no error passed: an aggregate there may read the argument as one value.
    const naAtA3: StoredCellValue[][] = [[1], [2], ["=NA()"]];
    assert.equal(valueBelow(naAtA3, "=IFNA(SUM(A1:IFERROR(1/0,A3),RAND()),99)"), 99);
    ["=SUM(A1:IFERROR(1/0,A3),RAND())", "=SUM(A1:IFNA(NA(),A3),RAND())", "=SUM(A1:IFERROR(1/0,A3:A3),RAND())"].forEach((formula) =>
      assert.deepEqual(valueBelow(naAtA3, formula), valueBelow(naAtA3, "=SUM(A1:A3,RAND())"), formula),
    );
  });

  it("reads a name spaced from its bracket as no call, as the evaluator does, though its cells hold one error", () => {
    // A1 and A3 hold the same error, so the spaced text's own error agrees with the cell it would name.
    const twoErrors: StoredCellValue[][] = [["=1/0"], [2], ["=1/0"], [4]];
    [
      ["=ROWS(LET (x,A1,A3):A4)", "=LET (x,A1,A3)"],
      ["=ROWS(IFERROR (A1,A3):A4)", "=IFERROR (A1,A3)"],
      ["=ROWS(IFNA (A1,A3):A4)", "=IFNA (A1,A3)"],
    ].forEach(([formula = "", alone = ""]) => assert.deepEqual(valueBelow(twoErrors, formula), valueBelow(twoErrors, alone), formula));
  });

  it("reads a LET deciding a call as before where the cell it decides holds an error, the LET's error perhaps the call's own", () => {
    // A3 holds IF's argument-count error, as an IF of three arguments past its test would; A1 and A2 hold numbers.
    const countError: StoredCellValue[][] = [[1], [2], ["=IF(1,2,3,4)"], [4]];
    ["IF(TRUE,A3,A1,A2)", "IFS(TRUE,A3,FALSE)", "SWITCH(1,A3)"].forEach((call) =>
      assert.deepEqual(valueBelow(countError, `=ROWS(LET(x,${call},x):A4)`), valueBelow(countError, `=LET(x,${call},x)`), call),
    );
    const twoErrors: StoredCellValue[][] = [["=1/0"], [2], ["=1/0"], [4]];
    assert.deepEqual(valueBelow(twoErrors, "=ROWS(LET(x,A2,LET (y,A1,A3)):A4)"), valueBelow(twoErrors, "=LET(x,A2,LET (y,A1,A3))"));
  });

  it("still reads the error where the range's cells are read", () => {
    assert.equal(shownBelow("=SUM(LET(x,B3,x):A5)"), "#DIV/0!");
    assert.equal(shownBelow("=SUM(IFNA(B3,A1):A5)"), "#DIV/0!");
    assert.equal(shownBelow("=SUM(IFERROR(1/0,B3):A5)"), "#DIV/0!");
  });
});

describe("a LET deciding a call beside `:` over a cell holding an error", () => {
  it("reads one whose call is spaced from its bracket or given a count it does not take as before, failing by its writing", () => {
    [
      ["=ROWS(LET(x,IF (TRUE,B3,A1),x):A5)", "#DIV/0!"],
      ["=ROWS(LET(x,IF(TRUE,B3,A1,A2),x):A5)", "#ERROR!"],
      ["=ROWS(LET(x,IFS(TRUE,B3,FALSE),x):A5)", "#ERROR!"],
      ["=ROWS(LET(x,IF(TRUE,B3,LET(y,A1,y,1)),x):A5)", "#DIV/0!"],
      ["=ROWS(LET(x,IF(TRUE,B3,LET(y,A1,z,1,)),x):A5)", "#DIV/0!"],
    ].forEach(([formula = "", before = ""]) => assert.equal(shownBelow(formula), before, formula));
  });

  it("reads one given more arguments than LET takes as before, failing by its writing with a code the cell holds too", () => {
    const countError: StoredCellValue[][] = [[1], [2], ["=IF(1,2,3,4)"], [4]];
    const tooLong = `LET(${"x,1,".repeat(126)}y,IF(TRUE,A3,A1),y)`;
    assert.deepEqual(valueBelow(countError, `=ROWS(${tooLong}:A4)`), valueBelow(countError, `=${tooLong}`));
  });

  it("reads one binding a group or an empty value as before, which LET holds otherwise than its in-place reading", () => {
    // LET holds the grouped (B1) as its text, which AND refuses; read in place it is B1, which AND skips.
    const textAtB1: StoredCellValue[][] = [[1, "abc"], [2], [3, "=NOT(B1)"], [4], [5]];
    assert.equal(shownBelow("=ROWS(LET(x,(B1),y,IF(AND(x,TRUE),B3,A1),y):A5)", textAtB1), "#VALUE!");
    // LET reads the empty x as 0 and picks B3; read in place it picks A1, holding the same error.
    const sameErrors: StoredCellValue[][] = [["=1/0"], [2], [3, "=1/0"], [4], [5]];
    assert.equal(shownBelow("=ROWS(LET(x,,y,IF(x=0,B3,A1),y):A5)", sameErrors), "#DIV/0!");
  });

  it("reads one the evaluator rewrites before reading it as before, the permit reading the LET only as written", () => {
    ["@B3", "SINGLE(B3)", "B3 B3", "B2:B3 B3:B4"].forEach((cell) => assert.equal(shownBelow(`=ROWS(LET(x,IF(TRUE,${cell},A1),x):A5)`), "#DIV/0!", cell));
  });

  it("decides from the LET as written, whatever the formula around it writes", () => {
    assert.equal(shownBelow("=COUNT(LET(x,IF(TRUE,B3,A1),x):A5,IF (TRUE,1))"), shownBelow("=COUNT(B3:A5,IF (TRUE,1))"));
  });

  it("answers a LET deciding a well-written call as the cell it decides, though that cell holds an error (#984)", () => {
    [
      ["=ROWS(LET(x,IF(TRUE,B3,A1),x):A5)", "=ROWS(B3:A5)"],
      ["=ROWS(LET(x,IFNA(B3,A1),x):A5)", "=ROWS(B3:A5)"],
      ["=ROWS(A1:LET(x,IF(TRUE,B3,A1),x))", "=ROWS(A1:B3)"],
      ["=COUNT(LET(x,CHOOSE(2,A1,B3),x):A5)", "=COUNT(B3:A5)"],
      ["=ROWS(LET(x,IFS(FALSE,A1,TRUE,B3),y,x,y):A5)", "=ROWS(B3:A5)"],
      ["=ROWS(LET(x,SWITCH(2,1,A1,B3),x):A5)", "=ROWS(B3:A5)"],
    ].forEach(([formula = "", written = ""]) => assert.equal(shownBelow(formula), shownBelow(written), formula));
    assert.equal(shownBelow("=ROWS(LET(x,IF(TRUE,B3,A1),x):A5)"), 3);
    // References written in lower case read alike, so the formula counts as unchanged.
    ["=ROWS(LET(x,IF(TRUE,b3,A1),x):A5)", "=ROWS(LET(x,IF(TRUE,B3,A1),x):a5)"].forEach((formula) => assert.equal(shownBelow(formula), 3, formula));
    // A1's #N/A comes first in the range, so SUM tells the range from the LET's #DIV/0! read as one value.
    const naAtA1: StoredCellValue[][] = [["=NA()"], [2], [3, "=1/0"], [4], [5]];
    assert.equal(shownBelow("=SUM(A1:LET(x,IF(TRUE,B3,A1),x))", naAtA1), "#N/A");
  });
});

describe("a whole-formula range ending at a passing call over a cell holding an error", () => {
  it("spills a whole-formula range as the range written", () => {
    const rows: StoredCellValue[][] = [[1], [2], ["=1/0"], ["=NA()"]];
    ["=A1:LET(x,A3,x)", "=IFNA(A3,A1):A1", "=IFERROR(A4,A3):A1", "=A1:LET(x,IF(TRUE,IFERROR(A4,A3),A1),x)"].forEach((formula) =>
      assert.deepEqual(spilledBlockBeside(formula, rows), spilledBlockBeside("=A1:A3", rows), formula),
    );
  });
});

describe("a plain LET beside `:` over a cell holding an error, by how its text is written", () => {
  it("reads a LET written outside ASCII as before, refusing an error agreement and keeping strict agreement", () => {
    // Outside ASCII a name may upper-case to a cell or another name LET does not read alike (`ı1` to `I1`, `ǰ` to `J̌`):
    // an equal error then proves nothing, and such a LET reads as before, deliberately even where it names its cell.
    const sameErrorAtI1: StoredCellValue[][] = [["=1/0", "", "", "", "", "", "", "", "=1/0"], [2], ["=1/0"], [4]];
    ["LET(\u01311,A3,I1:I1)", "LET(x,I1,\u01311,A3,y,x,y)", "LET(\u01311,A3,\u01311)", "LET(\u01f0,A3,\u01f0)"].forEach((call) =>
      assert.deepEqual(valueBelow(sameErrorAtI1, `=ROWS(${call}:A4)`), valueBelow(sameErrorAtI1, `=${call}`), call),
    );
    assert.equal(valueBelow(sameErrorAtI1, "=ROWS(LET(x,A3,S!I1:I2):A4)"), valueBelow(sameErrorAtI1, "=ROWS(S!I1:I2:A4)"));
    // A1 holds the combining-mark LET's own #NAME?, so only the ASCII gate refuses the agreement.
    const nameErrorAtA1: StoredCellValue[][] = [["=unknown"], [2], [3], [4]];
    ["LET(\u01f0,A1,J\u030c)", "LET(\u01f0,A1,y,J\u030c,y)"].forEach((call) => {
      assert.deepEqual(valueBelow(nameErrorAtA1, `=ROWS(${call}:A4)`), valueBelow(nameErrorAtA1, `=${call}`), call);
      assert.notDeepEqual(valueBelow(nameErrorAtA1, `=ROWS(${call}:A4)`), valueBelow(nameErrorAtA1, "=ROWS(A1:A4)"), call);
    });
    const numbers: StoredCellValue[][] = [[1, "", "", "", "", "", "", "", 7], [2], [3], [4]];
    // `ı1` upper-cases to a cell, so LET binds it no more: only names that do not stay positive here.
    ["\u01f0", "\u0390"].forEach((name) => assert.equal(valueBelow(numbers, `=ROWS(LET(${name},A3,${name}):A4)`), 2, name));
    assert.equal(valueBelow(numbers, "=ROWS(LET(\u01f0,A3,S!I1:I2):A4)"), valueBelow(numbers, "=ROWS(S!I1:I2:A4)"));
  });

  it("passes a plain LET spaced by ASCII whitespace controls over a cell holding an error", () => {
    const errorAtA1: StoredCellValue[][] = [["=1/0"], [2]];
    ["=ROWS(LET(x,\tA1,x):A2)", "=ROWS(LET(x,\nA1,\r\nx):A2)", "=ROWS(LET(x,\vA1,x):A2)", "=ROWS(LET(x,\fA1,x):A2)"].forEach((formula) =>
      assert.equal(valueBelow(errorAtA1, formula), valueBelow(errorAtA1, "=ROWS(A1:A2)"), JSON.stringify(formula)),
    );
  });
});

describe("a reference holding an error beside `:` where the cell's formula does not permit passing it", () => {
  it("reads as before where the range is not a whole argument of a plain reader held by no other call", () => {
    [
      ["=ROWS(IFNA(B3,A1):IFNA(NA(),A2))", "#DIV/0!"],
      ["=ISREF(LET(x,B3,x):A5)", false],
      ["=IFNA(ROWS(LET(x,B3,x):A5),9)", "#DIV/0!"],
      ["=PRODUCT(ROWS(LET(x,B3,x):A5))", "#DIV/0!"],
    ].forEach(([formula = "", before]) => assert.equal(shownBelow(String(formula)), before, String(formula)));
  });

  it("reads as before where the formula draws or names something a scan cannot see through", () => {
    assert.equal(shownBelow("=COUNT(LET(x,B3,x):A5,RAND())"), 1);
    assert.equal(countWithName("=COUNT(LET(x,B3,x):A5,D)"), 1);
    assert.equal(countWithName("=COUNT(B3:A5,D)"), 4);
    // A `$` is outside the cell's permit, so a LET deciding a call keeps strict agreement there too.
    assert.equal(shownBelow("=COUNT(LET(x,IF(TRUE,B3,A1),x):A5,$A$1)"), 1);
    // A rewrite anywhere in the cell, not only inside the LET, keeps strict agreement.
    assert.equal(shownBelow("=COUNT(LET(x,IF(TRUE,B3,A1),x):A5,@A1)"), 1);
  });

  it("reads as before where the formula holds another range end beside a call, each end decided alike", () => {
    const errorAtA3: StoredCellValue[][] = [[1], [2], ["=1/0"], ["=NA()"]];
    assert.equal(shownBelow("=COUNT(A1:IFNA(A3,$A$1),A1:LET(x,A3,x))", errorAtA3), 0);
    assert.equal(shownBelow("=COUNT(A1:IFNA(A3,RAND()),A1:LET(x,A3,x))", errorAtA3), 0);
    assert.equal(shownBelow("=ROWS(A1:IFNA(A3,RAND()))+ROWS(A1:IFERROR(A4,A4))", errorAtA3), "#DIV/0!");
  });

  it("keeps answers a reader around a choice reads as one value, as before (#992's shapes)", () => {
    // Passed there, a range met readers that had already chosen to read one value: #VALUE!, 0 or a lost spill.
    const naAtA3: StoredCellValue[][] = [[1], [2], ["=NA()"]];
    [
      ["=IFNA(SUM(IF(TRUE,A1:IFERROR(A3,A3),1),RAND()),99)", 99],
      ["=IFNA(SUM(IF(TRUE,A1:LET(x,A3,x),1),RAND()),99)", 99],
      ["=IFNA(SUMIF(IF(TRUE,A1:IFNA(A3,A3),1),1),1)", 1],
    ].forEach(([formula = "", before]) => assert.equal(shownBelow(String(formula), naAtA3), before, String(formula)));
    assert.equal(shownBelow("=ABS(IF(TRUE,A1:IFERROR(A3,A3),1))", naAtA3), "#N/A");
  });
});

const baseSeed = Number(process.env["ERROR_RANGE_END_SEED"] ?? Date.now() % 1_000_000);
// On engineValues' grid E8 holds #N/A, F8 #DIV/0!, B2 and C3 numbers, A11 is blank.
const NOT_AVAILABLE = ["E8"];
const OTHER_ERRORS = ["F8"];
const NO_ERRORS = ["B2", "C3", "A11"];
const CAUGHT_CELLS = ["F8", "E8"];
// A calculated first reading a cell or drawing passes an error-holding fallback as before, so only a target holding none takes it.
const CELL_FREE_CALCULATIONS = ["1/0", "NA()"];
const CAUGHT_CALCULATIONS = [...CELL_FREE_CALCULATIONS, "RAND()/0", "B2/0"];
const DECOYS = ["B1", "D5", "1"];
// Readers the cell-level permit lets pass an error-holding reference (plainDecision.ts READERS), then two it does not.
const PERMITTED_READERS = ["ROWS(A1:#)", "ROWS(#:A1)", "COLUMNS(#:F1)", "COUNT(B3:#)", "SUM(A1:#)"];
const READERS = [...PERMITTED_READERS, "COUNTBLANK(#:A12)", "ISREF(#:A1)"];
const SAMPLES = 120;

/** A call that passes `target`, as Excel reads it, written in one of the permitted forms; a LET deciding a call only
 *  beside a reader that permits writing its names in place (`decides`). */
function passing(target: string, random: Random, decides: boolean): string {
  const decoy = pick(random, DECOYS);
  const forms = [
    `LET(x,${target},x)`,
    `LET(x,${pick(random, NO_ERRORS)},y,${target},y)`,
    `IFERROR(${pick(random, CAUGHT_CELLS)},${target})`,
    `IFERROR(${pick(random, CELL_FREE_CALCULATIONS)},${target})`,
    `IFNA(NA(),${target})`,
  ];
  if (decides) forms.push(`LET(x,IF(TRUE,${target},${decoy}),x)`, `LET(x,CHOOSE(2,${decoy},${target}),x)`, `LET(x,IFS(FALSE,${decoy},TRUE,${target}),x)`);
  if (!NOT_AVAILABLE.includes(target)) forms.push(`IFNA(${target},${decoy})`);
  if (decides && !NOT_AVAILABLE.includes(target)) forms.push(`LET(x,IFNA(${target},${decoy}),x)`);
  if (NO_ERRORS.includes(target)) forms.push(`IFERROR(${target},${pick(random, DECOYS)})`, `IFERROR(${pick(random, CAUGHT_CALCULATIONS)},${target})`);
  return pick(random, forms);
}

describe(`a generated call passing a cell beside the range operator, the cell holding an error or not (seed ${baseSeed})`, () => {
  it("answers as the cell written directly", () => {
    const random = seededRandom(baseSeed);
    const targets = [...NOT_AVAILABLE, ...OTHER_ERRORS, ...NO_ERRORS];
    const pairs = Array.from({ length: SAMPLES }, (): [string, string] => {
      const target = pick(random, targets);
      const reader = pick(random, NO_ERRORS.includes(target) ? READERS : PERMITTED_READERS);
      return [reader.replace("#", passing(target, random, PERMITTED_READERS.includes(reader))), reader.replace("#", target)];
    });
    const values = engineValues([...new Set(pairs.flat())]);
    pairs.forEach(([through, direct]) => assert.deepEqual(values.get(through), values.get(direct), `seed ${baseSeed}: ${through}`));
  });
});
