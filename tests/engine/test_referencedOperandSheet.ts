// A call operand written as the reference it answers stays on its own sheet in a range chain naming another (#265):
// `IF(INDEX(…),19,'My Sheet'!$D1:INDEX(B2:D4,1,1)%)` answers as the chain alone does, bracketed or not.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculateWorkbook } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import type { CellValue, SourceCell } from "../../src/engine/types.ts";

const SIDE = 7;
const SHOWN = 3;
const FORMULA_COLUMN = 4;
// The right operand probed first takes the first count (F6), the left the second (F7).
const PROBED_RIGHT_TO_LEFT = "73";

/** A grid of blank cells holding `filled` (keyed `row,col`, 0-based). */
const gridOf = (filled: Readonly<Record<string, string | number>>): SourceCell[][] =>
  Array.from({ length: SIDE }, (_, row) => Array.from({ length: SIDE }, (_, col): SourceCell => ({ v: filled[`${row},${col}`] ?? "" })));

/** The cells `formula` fills from E1, three by three, on a workbook of Sheet1, My Sheet and Sheet2. */
function spillOf(formula: string): CellValue[][] {
  const own = gridOf({ "4,5": "=1/0", "5,5": 3, "6,5": 7, [`0,${FORMULA_COLUMN}`]: formula });
  const mine = gridOf({ "4,2": "text", "0,3": 2 });
  const [sheet] = calculateWorkbook([
    { name: "Sheet1", data: own },
    { name: "My Sheet", data: mine },
    {
      name: "Sheet2",
      data: [
        [{ v: 1 }, { v: 4 }],
        [{ v: 5 }, { v: 6 }],
      ],
    },
  ]);
  return Array.from({ length: SHOWN }, (_, row) => Array.from({ length: SHOWN }, (_, col) => sheet?.data[row]?.[FORMULA_COLUMN + col] ?? null));
}

const answerOf = (formula: string): CellValue => spillOf(formula)[0]?.[0] ?? null;

describe("a call operand's reference in a range chain naming a sheet", () => {
  it("answers the status row of #265 as #VALUE!, bracketed or not", () => {
    const bracketed = "=IF(INDEX('My Sheet'!C5:A1,1,1),19,('My Sheet'!$D1):INDEX(B2:D4,1,1)%)";
    const bare = "=IF(INDEX('My Sheet'!C5:A1,1,1),19,'My Sheet'!$D1:INDEX(B2:D4,1,1)%)";
    assert.equal(answerOf(bracketed), "#VALUE!");
    assert.deepEqual(spillOf(bare), spillOf(bracketed));
  });

  it("is the chain of two sheets an INDEX or LET operand ends, as with the call written alone in it", () => {
    [
      "Sheet2!A1:INDEX(B2:D4,1,1)",
      "Sheet2!A1:LET(x,B2,x)",
      "'My Sheet'!$D1:INDEX(B2:D4,1,1)%",
      "(INDEX(B2:D4,1,1)):Sheet2!A1",
      "Sheet2!A1 : ( INDEX(B2:D4,1,1) )",
    ].forEach((chain) => {
      assert.equal(answerOf(`=IF(INDEX(B9,1,1),19,${chain})`), "#VALUE!", chain);
      assert.equal(answerOf(`=${chain}`), "#VALUE!", chain);
    });
  });

  it("keeps a chain on one sheet as read before", () => {
    assert.deepEqual(spillOf("=IF(INDEX(B9,1,1),19,Sheet2!A1:INDEX(Sheet2!A1:B2,2,2))"), [
      [1, 4, ""],
      [5, 6, ""],
      ["", "", ""],
    ]);
    assert.deepEqual(spillOf("=IF(INDEX(B9,1,1),19,Sheet1!A1:INDEX(B2:D4,1,1))"), [
      [0, 0, ""],
      [0, 0, ""],
      ["", "", ""],
    ]);
  });
});

describe("which chains a call operand's reference joins on its sheet", () => {
  it("keeps a chain whose sheet is named only inside a call operand as before", () => {
    ["INDEX(F6,1,1)", "LET(y,F6,y)", 'INDIRECT("F6")'].forEach((end) =>
      ["IFNA(F6,Sheet2!B2)", "IFERROR(F6,Sheet2!B2)"].forEach((catcher) => {
        assert.equal(answerOf(`=IF(INDEX(B9,1,1),19,${end}:${catcher})`), 3, `${end}:${catcher}`);
        assert.equal(answerOf(`=IF(INDEX(B9,1,1),19,${catcher}:${end})`), 3, `${catcher}:${end}`);
      }),
    );
  });

  it("spills a chain on another sheet through a catcher inside IF as the chain alone", () => {
    ["INDEX(Sheet2!B2,1,1)", "LET(y,Sheet2!B2,y)", 'INDIRECT("Sheet2!B2")', "OFFSET(Sheet2!B2,0,0)"].forEach((end) =>
      ["IFNA(Sheet2!A2,0)", "IFERROR(Sheet2!A2,0)"].forEach((catcher) =>
        [`${catcher}:${end}`, `${end}:${catcher}`].forEach((chain) => {
          assert.deepEqual(spillOf(`=IF(INDEX(B9,1,1),19,${chain})`), spillOf(`=${chain}`), chain);
          assert.equal(answerOf(`=${chain}`), 5, chain);
        }),
      ),
    );
  });

  it("spills a chain with a catcher and a bare end, or a call answering an area, inside IF as the chain alone", () => {
    [
      "IFNA(Sheet2!A2,0):LET(y,Sheet2!A1:B2,y)",
      "LET(y,Sheet2!A1:B2,y):IFNA(Sheet2!A2,0)",
      "Sheet1:Sheet1!F5:INDEX(F6,1,1):IFERROR(F6,0)",
      "Sheet1!F6:INDEX(F6,1,1):IFERROR(F6,0)",
      "IFERROR(F6,0):INDEX(F6,1,1):Sheet1!F6",
    ].forEach((chain) => assert.deepEqual(spillOf(`=IF(INDEX(B9,1,1),19,${chain})`), spillOf(`=${chain}`), chain));
  });

  it("reads a chain with a signed or grouped call or name as the chain alone", () => {
    ["Sheet2!A1:INDEX(F6,1,1):+IFNA(1/0,0)", "Sheet2!A1:INDEX(F6,1,1):+undefinedName", "Sheet2!A1:INDEX(F6,1,1):(IFNA(1/0,0)+0)"].forEach((chain) =>
      assert.deepEqual(spillOf(`=IF(INDEX(B9,1,1),19,${chain})`), spillOf(`=${chain}`), chain),
    );
  });

  it("answers a chain from a span of sheets inside IF as the chain alone", () => {
    ["Sheet1:Sheet2!A1", "'Sheet1:Sheet2'!A1"].forEach((span) =>
      ["INDEX(F6,1,1)", "LET(y,F6,y)", 'INDIRECT("F6")'].forEach((end) => {
        const chain = `${span}:${end}`;
        assert.equal(answerOf(`=IF(INDEX(B9,1,1),19,${chain})`), answerOf(`=${chain}`), chain);
      }),
    );
  });

  it("reads an operand after a long run of spaces and brackets without failing", () => {
    const RUN = 30000;
    assert.equal(answerOf(`=ABS(${" ".repeat(RUN)}INDEX(F6,1,1))`), 3);
    assert.equal(answerOf(`=ABS(${"(".repeat(RUN)}INDEX(F6,1,1)${")".repeat(RUN)})`), answerOf("=ABS(INDEX(F6,1,1))"));
  });

  it("answers each chain inside IF with a call deciding as the chain alone", () => {
    const starts = ["A1", "Sheet1!A1", "Sheet2!A1", "'My Sheet'!$D1", "$A$1"];
    const calls = ["INDEX(B2:D4,1,1)", "INDEX(Sheet2!A1:B2,2,2)", "LET(x,B2,x)", "LET(x,Sheet2!B2,x)", "INDEX('My Sheet'!A1:D2,1,1)"];
    const tails = ["", "%", "+0"];
    starts.forEach((start) =>
      calls.forEach((call) =>
        tails.forEach((tail) => {
          const chain = `${start}:${call}${tail}`;
          assert.deepEqual(spillOf(`=IF(INDEX(B9,1,1),19,${chain})`), spillOf(`=${chain}`), chain);
        }),
      ),
    );
  });
});

describe("the order a call operand's reference is probed in", () => {
  it("calls a workbook function inside the operands right to left, as before", () => {
    const counter = { calls: 0 };
    const ticking: FunctionDefinition = { name: "TICK", minArgs: 1, maxArgs: 2, handler: () => (counter.calls += 1) };
    const choice = "CHOOSE(REDUCE(1,{1},TICK),F6,F7)";
    [`=${choice}&${choice}`, `=IF(INDEX(B9,1,1),0,${choice}&${choice})`].forEach((formula) => {
      counter.calls = 0;
      assert.equal(String(functionRegistry.withOverlay(new Map([["TICK", ticking]]), () => answerOf(formula))), PROBED_RIGHT_TO_LEFT, formula);
    });
  });
});
