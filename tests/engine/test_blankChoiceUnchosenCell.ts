// A choosing call's empty-cell reading tells the emptiness only of the cell its decision picks: a cell in a
// branch not taken is never read, so a table that could spill into it is not calculated for it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankChosen } from "../../src/engine/blankChoice.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

/** What row 1 of sheet S answers with `cells` written across it. */
function firstRow(cells: readonly (string | number | null)[]): CellValue[] {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [cells.map((v) => ({ v }))] }]);
  return cells.map((_, col) => sheet?.data[0]?.[col] ?? null);
}

const UNCHOSEN_C1 = [
  "=SUM(IF(FALSE,C1,7))",
  "=SUM(IF(FALSE,(C1),7))",
  "=SUM(IF(TRUE,7,C1))",
  "=SUM(CHOOSE(2,C1,7))",
  "=SUM(IFS(FALSE,C1,TRUE,7))",
  "=SUM(SWITCH(2,1,C1,7))",
  "=SUM(IFERROR(7,C1))",
  "=SUM(IFNA(7,C1))",
];

describe("a cell in a branch a choosing call does not take", () => {
  it("is not read, so a table spilling into it beside the call is no cycle (the issue's rows)", () => {
    UNCHOSEN_C1.forEach((formula) => assert.deepEqual(firstRow([formula, "=HSTACK(1,A1)", null]), [7, 1, 7], formula));
  });

  it("answers as the one-cell range written in its place", () => {
    UNCHOSEN_C1.forEach((formula) =>
      assert.deepEqual(firstRow([formula, "=HSTACK(1,A1)", null]), firstRow([formula.replace("C1", "C1:C1"), "=HSTACK(1,A1)", null]), formula),
    );
  });

  it("leaves the sheet drawing once", () => {
    const { answer, draws } = withScriptedDraws([0.5], () => firstRow(["=SUM(IF(FALSE,C1,7))", "=HSTACK(RAND(),A1)", null]));
    assert.deepEqual({ answer, draws }, { answer: [7, 0.5, 7], draws: 1 });
  });
});

describe("the cell a choosing call does take", () => {
  it("reads what a table spilled into it", () => {
    assert.deepEqual(firstRow(['=IF(TRUE,C1)&"!"', "=HSTACK(1,5)", null]), ["5!", 1, 5]);
    assert.deepEqual(firstRow(['=CHOOSE(2,D1,C1)&"!"', "=HSTACK(1,5)", null]), ["5!", 1, 5]);
  });

  it("reads as empty where nothing spilled into it", () => {
    assert.deepEqual(firstRow(['=IF(TRUE,D1)&"!"', "=HSTACK(1,5)", null]), ["!", 1, 5]);
  });

  it("still meets the call that reads it in a cycle", () => {
    assert.deepEqual(firstRow(["=SUM(IF(TRUE,C1,7))", "=HSTACK(1,A1)", null]).slice(0, 2), ["#REF!", "#REF!"]);
  });
});

/** A reader whose cells `empty` are empty once spills settle and `mayBeEmpty` before, recording each lookup. */
function recordingReader(empty: readonly string[], mayBeEmpty: readonly string[] | undefined) {
  const told: string[] = [];
  const evaluated: string[] = [];
  const reader = {
    evaluate: (text: string): FormulaValue => (evaluated.push(text), text === "TRUE"),
    isCellEmpty: (ref: string) => (told.push(ref), empty.includes(ref)),
    ...(mayBeEmpty === undefined ? {} : { mayBeCellEmpty: (ref: string) => mayBeEmpty.includes(ref) }),
    isBuiltIn: () => true,
    mayAnswerTable: () => false,
  };
  return { reader, told, evaluated };
}

describe("the pure reading, with emptiness before spills sketched apart", () => {
  it("tells the emptiness only of the cell chosen", () => {
    const { reader, told } = recordingReader(["C1", "D1"], ["C1", "D1"]);
    assert.equal(blankChosen("IF(FALSE,C1,D1)", reader), "D1");
    assert.deepEqual(told, ["D1"]);
  });

  it("tells nothing when the chosen argument is no cell", () => {
    const { reader, told } = recordingReader(["C1"], ["C1"]);
    assert.equal(blankChosen("IF(FALSE,C1,7)", reader), null);
    assert.deepEqual(told, []);
  });

  it("evaluates nothing when no cell written may be empty", () => {
    const { reader, told, evaluated } = recordingReader([], []);
    assert.equal(blankChosen("IF(TRUE,C1,D1)", reader), null);
    assert.deepEqual({ told, evaluated }, { told: [], evaluated: [] });
  });

  it("answers no empty cell where a spill fills the chosen cell", () => {
    const { reader, told } = recordingReader([], ["C1"]);
    assert.equal(blankChosen("IF(TRUE,C1,7)", reader), null);
    assert.deepEqual(told, ["C1"]);
  });

  it("sketches with the settled emptiness where no sketch is given", () => {
    const { reader, told } = recordingReader(["C1"], undefined);
    assert.equal(blankChosen("IF(TRUE,C1,7)", reader), "C1");
    assert.deepEqual(told, ["C1", "C1"]);
  });
});
