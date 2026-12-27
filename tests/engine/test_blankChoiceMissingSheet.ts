// A choosing call's empty-cell reading takes a cell on a sheet the workbook lacks for a filled one: that cell answers
// #REF!, never a blank, so the call is left to its own evaluation, which catches the error or never reads the cell (#847).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankChosen } from "../../src/engine/blankChoice.ts";
import { invalidRefError } from "../../src/engine/formulaError.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** What A1 of sheet S answers with `formula` in it, C1 holding `c1`, and D1 a formula reading a missing sheet. */
function answerOf(formula: string, c1: number | null): CellValue {
  const data = [[{ v: formula }, { v: null }, { v: c1 }, { v: "=Missing!A1" }]];
  return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[0] ?? null;
}

const C1_STATES = [5, null] as const;

describe("a choosing call over a cell on a missing sheet (#847)", () => {
  it("answers the issue's rows", () => {
    assert.equal(answerOf("=SUM(IFERROR(Missing!A1,IF(TRUE,7,C1)))", 5), 7);
    assert.equal(answerOf("=SUM(IFERROR(Missing!A1,IF(TRUE,7,C1)))", null), 7);
  });

  it("still passes the #REF! on where the call reads the cell and does not catch it", () => {
    ["=SUM(IFNA(Missing!A1,IF(TRUE,7,C1)))", "=SUM(IF(TRUE,Missing!A1,C1))", "=IFNA(Missing!A1,C1)"].forEach((formula) =>
      C1_STATES.forEach((c1) => assert.equal(answerOf(formula, c1), "#REF!", formula)),
    );
  });

  it("answers as the same call over a cell holding a missing sheet's #REF!", () => {
    const outers = ["SUM(#)", "#", '#&"!"', "N(#)", "LEN(#)"];
    const calls = ["IFERROR(@,X)", "IFNA(@,X)", "IF(TRUE,@,X)", "IF(FALSE,@,X)", "CHOOSE(2,@,X)", "IFS(FALSE,@,TRUE,X)", "SWITCH(1,2,@,X)"];
    const fallbacks = ["7", "C1", "IF(TRUE,7,C1)", "IF(FALSE,7,C1)", "B1", "NA()"];
    outers.forEach((outer) =>
      calls.forEach((call) =>
        fallbacks.forEach((fallback) =>
          C1_STATES.forEach((c1) => {
            const written = (cell: string): string => `=${outer.replace("#", call.replace("@", cell).replace("X", fallback))}`;
            assert.deepEqual(answerOf(written("Missing!A1"), c1), answerOf(written("D1"), c1), `${written("Missing!A1")} C1=${c1}`);
          }),
        ),
      ),
    );
  });
});

const WRITTEN: Readonly<Record<string, CellValue>> = { TRUE: true, FALSE: false };

describe("blankChosen with a cell whose emptiness cannot be told", () => {
  const reader = (failure: unknown) => ({
    evaluate: (text: string) => WRITTEN[text] ?? 0,
    isBuiltIn: () => true,
    mayAnswerTable: () => false,
    isCellEmpty: (ref: string): boolean => {
      if (ref.startsWith("Missing!")) throw failure;
      return ref === "C1";
    },
  });

  it("reads the cell as filled, so the call answers the empty cell it falls back to, or none", () => {
    assert.equal(blankChosen("IF(TRUE,7,Missing!A1)", reader(invalidRefError("Missing!A1"))), null);
    assert.equal(blankChosen("IF(FALSE,Missing!A1,C1)", reader(invalidRefError("Missing!A1"))), "C1");
    assert.equal(blankChosen("IF(TRUE,Missing!A1,C1)", reader(invalidRefError("Missing!A1"))), null);
  });

  it("lets any other failure through", () => {
    assert.throws(() => blankChosen("IF(TRUE,Missing!A1,C1)", reader(new TypeError("not a formula failure"))), TypeError);
  });
});
