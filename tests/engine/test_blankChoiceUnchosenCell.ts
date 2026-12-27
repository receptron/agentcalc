// A choosing call's empty-cell reading tells the emptiness only of the cell its decision picks: a cell in a
// branch not taken is never read, so a table that could spill into it is not calculated for it.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankChosen } from "../../src/engine/blankChoice.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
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

describe("a choosing call beside a cell a table spills into", () => {
  it("reads a missing sheet past a written cell as the formula does, and none past one a table may fill", () => {
    assert.equal(firstRow(["=SUM(IF(TRUE,C1,Missing!A1))", null, 5])[0], "#REF!");
    assert.equal(firstRow(["=SUM(IF(TRUE,C1,Missing!A1))", "=HSTACK(1,5)", null])[0], 5);
    assert.equal(firstRow(["=SUM(IF(TRUE,D1,Missing!A1))", "=HSTACK(1,5)", null, null])[0], 0);
    assert.equal(firstRow(["=SUM(IF(FALSE,C1,Missing!A1))", "=HSTACK(1,5)", null])[0], "#REF!");
  });

  it("reads a missing sheet past a cell a table would spill into but a value or a formula fills", () => {
    assert.equal(firstRow(["=SUM(IF(TRUE,C1,Missing!A1))", "=HSTACK(1,5)", 9])[0], "#REF!");
    assert.equal(firstRow(["=SUM(IF(TRUE,C1,Missing!A1))", "=HSTACK(1,5)", '=""'])[0], "#REF!");
  });

  it("settles a cell a table may fill, as before, where the call may answer anew", () => {
    const { answer, draws } = withScriptedDraws([0.2], () => firstRow(["=SUM(IF(FALSE,C1,IF(TRUE,RAND(),Missing!A1)))", "=HSTACK(1,5)", null])[0]);
    assert.deepEqual({ answer, draws }, { answer: "#REF!", draws: 0 });
    const counted = withCountingFoo(() => withScriptedDraws([0.1], () => firstRow(["=SUM(IF(SUM(MAP({1},FOO))=1,C1,RAND()))", "=HSTACK(1,5)", null])[0]));
    assert.deepEqual(counted, { answer: { answer: 5, draws: 0 }, calls: 1 });
    const settled = withCountingFoo(() => firstRow(["=SUM(IF(SUM(MAP({1},FOO))=1,C1,7))", "=HSTACK(1,5)", null])[0]);
    assert.deepEqual(settled, { answer: 5, calls: 1 });
  });

  it("settles a cell a table may fill, as before, where a sampler is handed on by name", () => {
    ["MAP({1},{1},LHS)", 'MAP({"expon"},{1},{1},RANDOM.DRAW)', "MAP({2},{1},SAMPLE)"].forEach((sampled) => {
      const formula = `=SUM(IF(SUM(${sampled})>0.4,C1,7))`;
      const beside = withScriptedDraws([0.5, 0.5, 0.5], () => firstRow([formula, "=HSTACK(1,5)", null])[0]);
      const written = withScriptedDraws([0.5, 0.5, 0.5], () => firstRow([formula, null, 5])[0]);
      assert.deepEqual(beside, written, sampled);
    });
  });

  it("meets a missing sheet past a cell a table may fill when the call reads it, where a catcher catches it", () => {
    assert.equal(firstRow(["=SUM(IFERROR(IFS(C1,5,Missing!A1,7),9))", "=HSTACK(1,0)", null])[0], 9);
    assert.equal(firstRow(["=SUM(IFERROR(SWITCH(C1,Missing!A1,5,7),9))", "=HSTACK(1,0)", null])[0], 9);
  });

  // Sibling choices settle their chosen cells as the evaluation reaches them, so the later spill (B2) wins the collision.
  it("settles two chosen cells a table may fill in the order the formula reads them", () => {
    const [[a1, , , d1] = [], [, b2] = []] = grid([
      ["=SUM(IF(TRUE,D1,7),IF(TRUE,C2,7))", null, null, "=VSTACK(1,2)"],
      [null, "=HSTACK(1,5,3)", null, null],
    ]);
    assert.deepEqual([a1, b2, d1], ["#SPILL!", 1, "#SPILL!"]);
  });

  it("keeps a workbook function's blank answer and a name bound over it", () => {
    assert.deepEqual(
      withCountingFoo(() => firstRow(['=IF(SUM(MAP({1},FOO)),C1,7)&"!"', null, null])[0]),
      { answer: "!", calls: 2 },
    );
    assert.deepEqual(
      withCountingFoo(() => firstRow(['=IF(SUM(LET(FOO,1,FOO)),C1,7)&"!"', null, null])[0]),
      { answer: "!", calls: 0 },
    );
  });

  // Deciding first calculates what the condition reads (D1) before the chosen cell's pending spill (B2), the order the
  // call reads them in; settling C2 before the decision is the look-up of an unchosen cell this reading no longer makes.
  it("calculates the condition before the chosen cell's spill", () => {
    const [[a1, , , d1] = [], [, b2] = []] = grid([
      ["=SUM(IF(IFERROR(D1,1)>0,C2,7))", null, null, "=VSTACK(1,2)"],
      [null, "=HSTACK(1,5,3)", null, null],
    ]);
    assert.deepEqual([a1, b2, d1], [0, "#SPILL!", 1]);
  });
});

/** What sheet S answers with `rows` written in it. */
function grid(rows: readonly (readonly (string | number | null)[])[]): CellValue[][] {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: rows.map((row) => row.map((v) => ({ v }))) }]);
  return (sheet?.data ?? []).map((row) => row.map((cell) => cell ?? null));
}

/** What `run` answers with a workbook function FOO answering how many times it has been called, and that count. */
function withCountingFoo<T>(run: () => T): { answer: T; calls: number } {
  const calls: number[] = [];
  const foo: FunctionDefinition = { name: "FOO", minArgs: 1, maxArgs: 1, handler: () => (calls.push(1), calls.length) };
  const answer = functionRegistry.withOverlay(new Map([["FOO", foo]]), run);
  return { answer, calls: calls.length };
}

/** A reader whose cells `empty` are empty once spills settle and `mayBeEmpty` may be before, recording each settled
 *  lookup and evaluation. */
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

describe("the pure reading, cells not chosen only sketched", () => {
  it("tells the settled emptiness only of the cell chosen", () => {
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

  it("answers no empty cell where the chosen cell is filled once settled", () => {
    const { reader, told } = recordingReader([], ["C1"]);
    assert.equal(blankChosen("IF(TRUE,C1,7)", reader), null);
    assert.deepEqual(told, ["C1"]);
  });

  it("tells emptiness by isCellEmpty where no sketch is given", () => {
    const { reader, told } = recordingReader(["C1"], undefined);
    assert.equal(blankChosen("IF(TRUE,C1,7)", reader), "C1");
    assert.deepEqual(told, ["C1", "C1"]);
  });
});
