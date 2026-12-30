// A drawing catcher beside ':' is read ahead before the drawn choices written after it that end a range, so it takes
// the first draw, as LET binding it does (#978).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

// The issue's sheet: A1:A4 = 1, 2, 3, 4; the formula is written in A5.
const ROWS: StoredCellValue[][] = [[1], [2], [3], [4]];
const LOW = 0.2;
const HIGH = 0.7;
const SCRIPT_LENGTH = 3;
// Past the doubles: a literal this long reads as infinity.
const OVERFLOWING_DIGITS = 310;
const SCRIPTS: readonly (readonly number[])[] = Array.from({ length: 2 ** SCRIPT_LENGTH }, (_, n) =>
  Array.from({ length: SCRIPT_LENGTH }, (__, bit) => ((n >> bit) & 1 ? HIGH : LOW)),
);
const CATCHERS = ["IFERROR(1/(RAND()>0.5),A1)", "IFERROR(1/(RAND()>0.5),A1:A2)", "IFNA(IF(RAND()>0.5,1,NA())+0,A2)", "IFERROR(RANDBETWEEN(1,2)/0,A1)"];
const CHOICES = ["IF(RAND()<0.5,A3,A4)", "IFS(RAND()<0.5,A3,TRUE,A4)", "CHOOSE(RANDBETWEEN(1,2),A3,A4)", "SWITCH(RANDBETWEEN(1,2),1,A3,A4)"];
// Each writes `catcher:choice` (as `d` for its LET form) where the catcher is the first draw written.
const WRAPS: readonly ((range: string) => string)[] = [
  (range) => `COUNTIF(${range},1)`,
  (range) => `SUM(${range})`,
  (range) => `ROWS(${range})`,
  (range) => `SUM(${range})+RAND()`,
  (range) => `SUM(${range})+SUM(A1:IF(RAND()<0.5,A2,A3))`,
  (range) => `LET(x,1,SUM(${range}))`,
];

// Shapes the rule does not reach, at main's answers and draw counts.
const READS_AS_BEFORE: readonly (readonly [string, readonly number[], CellValue, number])[] = [
  // A draw written before the catcher.
  ["=RAND()+COUNTIF(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4),1)", [LOW, HIGH, LOW], 1.7, 3],
  // A drawn choice after it answering a value, or a LET.
  ["=COUNTIF(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,5),1)", [LOW, HIGH, LOW], "#VALUE!", 2],
  ["=COUNTIF(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,5),1)", [HIGH, LOW, HIGH], 0, 1],
  ["=COUNTIF(IFERROR(1/(RAND()>0.5),A1):LET(r,RAND(),IF(r<0.5,A3,A4)),1)", [LOW, HIGH, LOW], 0, 0],
  // Two drawn choices after it, one answering a value, in either order.
  ["=SUM(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4))+SUM(A1:IF(RAND()<0.5,A2,5))", [LOW, LOW, HIGH], "#VALUE!", 3],
  ["=SUM(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A2,5))+SUM(A1:IF(RAND()<0.5,A3,A4))", [HIGH, LOW, LOW], 13, 3],
  // In an argument read only when needed.
  ["=XLOOKUP(9,A1:A4,A1:A4,COUNTIF(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4),1))", [HIGH, LOW, HIGH], 1, 2],
  // A catcher whose bracket does not touch its name, a reference call held for a branch, an OFFSET base computed.
  ["=SUM(IFERROR (1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4))", [LOW, HIGH, LOW], "#VALUE!", 2],
  ["=SUM(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4))+IF(A1>5,INDEX(A1:A4,1),0)", [HIGH, LOW, HIGH], 10, 2],
  ["=SUM(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4))+SUM(OFFSET(INDEX(A1:A4,1),0,0))", [HIGH, LOW, HIGH], 11, 2],
  // No later choice drawing: a LET written beside one cell still reads its names in place.
  ["=SUM(IFERROR(1/(RAND()>0.5),A1):A2)+SUM(A1:LET(x,A3,x))", [LOW, HIGH, LOW], 9, 1],
  // No later drawing choice, or a catcher that does not draw, with a draw after that keeps the usual pass from it.
  ["=NA()+SUM(IFERROR(1/(RAND()>0.5),A1):A3)+RAND()", [LOW, HIGH, LOW], "#N/A", 0],
  ["=NA()+SUM(IFERROR(A5+1,A1):IF(RAND()<0.5,A3,A4))+RAND()", [LOW, HIGH, LOW], "#N/A", 1],
  // A catcher the pass does not permit is left for the usual pass, which settles the value arm after it.
  ["=SUM(IFERROR(A1,A2):A3)+SUM(IF(RAND()<0.5,2,A1):A3)", [LOW, HIGH, LOW], "#VALUE!", 1],
  // A fallback that may read the formula's own cell.
  ["=NA()+SUM(IFERROR(1/(RAND()>0.5),A5):IF(RAND()<0.5,A3,A4))", [LOW, HIGH, LOW], "#N/A", 2],
  // Uncaught there, the fallback is never read, so the formula's own cell is not either: as the LET form answers.
  ["=NA()+SUM(IFERROR(1/(RAND()>0.5),A5):IF(RAND()<0.5,A3,A4))", [HIGH, LOW, HIGH], "#N/A", 2],
];

/** The answer's error code, or the answer itself. */
const shown = (answer: CellValue): CellValue => (isSpreadsheetErrorValue(answer) ? answer.code : answer);

/** What `formula` answers below `rows` while RAND answers `script`, and how many draws it takes. */
function drawn(formula: string, script: readonly number[], rows: StoredCellValue[][] = ROWS): { answer: CellValue; draws: number } {
  const { answer, draws } = withScriptedDraws(script, () => valueBelow(rows, formula));
  return { answer: shown(answer), draws };
}

describe("a drawing catcher beside ':' before a drawn choice written after it", () => {
  it("answers the issue's rows in written order", () => {
    const cases: readonly (readonly [string, readonly number[], CellValue])[] = [
      ["=COUNTIF(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4),1)", [LOW, HIGH], 1],
      ["=COUNTIF(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4),1)", [HIGH, LOW], "#VALUE!"],
      ["=COUNTIF(IFERROR(1/(RAND()>0.5),A1:A2):IF(RAND()<0.5,A3,A4),1)", [LOW, HIGH], 1],
      ["=COUNTIF(IFERROR(1/(RAND()>0.5),A1:A2):IF(RAND()<0.5,A3,A4),1)", [HIGH, LOW], "#VALUE!"],
      // INDIRECT beside it reads A1 after both draws.
      ['=SUM(IFERROR(1/(RAND()>0.5),A2):IF(RAND()<0.5,A3,A4))+INDIRECT("A1")', [LOW, HIGH], 10],
      // A later choice that does not draw need not be one the list permits.
      ["=SUM(IFERROR(1/(RAND()>0.5),A1):IF(RAND()<0.5,A3,A4))+SUM(A1:IF(A1>0,A2,A3))", [LOW, HIGH], 13],
    ];
    cases.forEach(([formula, script, answer]) => assert.deepEqual(drawn(formula, script), { answer, draws: 2 }, `${formula} ${script.join(",")}`));
  });

  it("answers and draws as LET binding the catcher, under every scripted order", () => {
    CATCHERS.forEach((catcher) =>
      CHOICES.forEach((choice) =>
        WRAPS.forEach((wrap) => {
          const formula = `=${wrap(`${catcher}:${choice}`)}`;
          const bound = `=LET(d,${catcher},${wrap(`d:${choice}`)})`;
          SCRIPTS.forEach((script) => assert.deepEqual(drawn(formula, script), drawn(bound, script), `${formula} ${script.join(",")}`));
        }),
      ),
    );
  });

  it("answers and draws as the LET form, as before, where a later choice may answer no cell or the first a reference", () => {
    const counted = (range: string): string => `COUNTIF(${range},1)`;
    const summed = (range: string): string => `SUM(${range})`;
    const shapes: readonly (readonly [(range: string) => string, string, string])[] = [
      [counted, "IFERROR(1/(RAND()>0.5),A2)", "IF(RAND()>0.5,A3)"],
      [counted, "IFERROR(1/(RAND()>0.5),A2)", "IFS(RAND()>0.5,A3)"],
      [counted, "IFERROR(1/(RAND()>0.5),A2)", "SWITCH(RAND()>0.5,TRUE,A3)"],
      [counted, "IFERROR(1/(RAND()>0.5),A2)", "CHOOSE(RAND()*3,A3,A4)"],
      [counted, "IFERROR(1/(RAND()>0.5),A2)", "IF(1/(RAND()>0.5),A3,A4)"],
      [counted, "IFERROR(IF(RAND()>0.5,1,RAND()/0)+0,A2)", "IFS(RAND()>0.5,A3,RANDBETWEEN(2,1)>0,A4,TRUE,A3)"],
      [counted, "IFERROR(1/(RAND()>0.5),A2)", "IFS(RAND()>0.5,A3,RAND ()>0.5,A4,TRUE,A3)"],
      [counted, "IFERROR(1/(RAND()>0.5),A2)", "SWITCH(RAND()>0.5,TRUE,A3,T RUE,A4,A3)"],
      [counted, "IFERROR(1/(RAND()>0.5),A2)", `SWITCH(RAND()>0.5,TRUE,A3,${"9".repeat(OVERFLOWING_DIGITS)},A4,A3)`],
      [summed, "IFERROR(IF(RAND()<0.5,1/0,A1),A1)", "IF(RAND()<0.5,A3,A3)"],
      [summed, "IFNA(IF(RAND()<0.5,NA(),A1),A1)", "IF(RAND()<0.5,A3,A3)"],
    ];
    shapes.forEach(([wrap, catcher, choice]) => {
      const formula = `=${wrap(`${catcher}:${choice}`)}`;
      const bound = `=LET(d,${catcher},${wrap(`d:${choice}`)})`;
      assert.deepEqual(drawn(formula, [HIGH, LOW, HIGH]), drawn(bound, [HIGH, LOW, HIGH]), formula);
    });
  });

  it("reads as before where the rule does not reach", () => {
    READS_AS_BEFORE.forEach(([formula, script, answer, draws]) =>
      assert.deepEqual(drawn(formula, script), { answer, draws }, `${formula} ${script.join(",")}`),
    );
  });
});

describe("a drawing catcher beside ':' in further shapes", () => {
  it("reads each of two catchers in ranges of their own before the choice written after them", () => {
    const formula = "=SUM(A2:IFERROR(1/(RAND()>0.5),A1))+SUM(A2:IFERROR(1/(RAND()>0.5),A1))+SUM(IF(RAND()<0.5,A3,A4):A4)";
    assert.deepEqual(drawn(formula, [LOW, LOW, HIGH]), { answer: 10, draws: 3 });
  });

  it("reads as before where the fallback is a formula reading the formula's cell", () => {
    const rows: StoredCellValue[][] = [[1], ["=A5+1"], [3], [4]];
    const formula = "=NA()+SUM(IFERROR(1/(RAND()>0.5),A2):IF(RAND()<0.5,A3,A4))";
    assert.deepEqual(drawn(formula, [LOW, HIGH, LOW], rows), { answer: "#N/A", draws: 2 });
  });
});
