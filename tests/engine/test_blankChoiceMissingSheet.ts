// IFERROR's first argument, answering no table, catches the #REF! of a cell on a sheet the workbook lacks, where a
// reader reads it for the empty cell it may answer (#847): the call answers as over a cell holding that #REF!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { blankChosen } from "../../src/engine/blankChoice.ts";
import { invalidRefError } from "../../src/engine/formulaError.ts";
import { isRecord } from "../../src/engine/guards.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { REF_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, SourceCell } from "../../src/engine/types.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

/** What A1 of sheet S answers with `formula` in it, C1 holding `c1`, and D1 a formula reading a missing sheet. */
function answerOf(formula: string, c1: number | null): CellValue {
  const data = [[{ v: formula }, { v: null }, { v: c1 }, { v: "=Missing!A1" }]];
  return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[0] ?? null;
}

const C1_STATES = [5, null] as const;

describe("IFERROR over a cell on a missing sheet, read by a reader (#847)", () => {
  it("answers the issue's rows", () => {
    C1_STATES.forEach((c1) => assert.equal(answerOf("=SUM(IFERROR(Missing!A1,IF(TRUE,7,C1)))", c1), 7));
  });

  it("reads a caught area or match type once, as over the error cell", () => {
    ["=INDEX((A1:A2,B1:B2),1,1,IFERROR(Missing!A1,2))", "=MATCH(5,{1;5},IFERROR(Missing!A1,0))", "=SUM(IFERROR(Missing!A1,C1))"].forEach((formula) =>
      C1_STATES.forEach((c1) => assert.deepEqual(answerOf(formula, c1), answerOf(formula.replace("Missing!A1", "D1"), c1), formula)),
    );
  });

  it("answers as the same call over a cell holding a missing sheet's #REF!", () => {
    const outers = ["SUM(#)", "#", "COUNTA(#)", "ISBLANK(#)", "ROWS(#)", "N(#)", "LEN(#)", "ISREF(#)"];
    const calls = ["IFERROR(@,X)", "IFERROR(IF(TRUE,@,X),X)", "IFERROR(IF(FALSE,@,X),X)", "IFERROR(@,IFERROR(D1,X))"];
    const fallbacks = ["7", "C1", "IF(TRUE,7,C1)", "IF(FALSE,7,C1)", "B1", "NA()"];
    outers.forEach((outer) =>
      calls.forEach((call) =>
        fallbacks.forEach((fallback) =>
          C1_STATES.forEach((c1) => {
            const written = (cell: string): string => `=${outer.replace("#", call.replaceAll("@", cell).replaceAll("X", fallback))}`;
            assert.deepEqual(answerOf(written("Missing!A1"), c1), answerOf(written("D1"), c1), `${written("Missing!A1")} C1=${c1}`);
          }),
        ),
      ),
    );
  });

  it("still answers #REF! where nothing catches it, or a range operator joins the catch", () => {
    const formulas = [
      "=SUM(IFNA(Missing!A1,IF(TRUE,7,C1)))",
      "=SUM(IF(TRUE,Missing!A1,C1))",
      "=SUM(IF(FALSE,Missing!A1,7))",
      "=IFNA(Missing!A1,C1)",
      "=SUM(B1:IFERROR(Missing!A1,C1))",
    ];
    formulas.forEach((formula) => C1_STATES.forEach((c1) => assert.equal(answerOf(formula, c1), "#REF!", formula)));
  });

  it("answers as over the cell holding the #REF! where the first argument may answer a table, or the cell may draw (#870)", () => {
    const formulas = [
      "=SUM(IFERROR(IF({FALSE,TRUE},Missing!A1,7),11))",
      "=ISBLANK(IFERROR(IF(RAND()<1,Missing!A1,1),B1))",
      "=ROWS(IFERROR(Missing!A1,IF(RAND()<0.5,1/0,1)))",
      "=SUM(IF(TRUE,IFERROR(Missing!A1,1),1))",
      "=SUM(IFERROR(Missing!A1,IFERROR(Missing!A1,7)))",
      "=SUM(IF(FALSE,B1,IFERROR(Missing!A1,1)))",
      "=SUM(IFERROR(Missing!A1,1),RAND())",
      "=SUM(IFERROR(Missing!A1,1))+NOW()",
      "=SUM(CHOOSE(2,B1,IFERROR(Missing!A1,1)))",
    ];
    formulas.forEach((formula) =>
      C1_STATES.forEach((c1) => {
        const drawn = (written: string) => withRecordedCalls(() => withScriptedDraws([0.9, 0.1], () => answerOf(written, c1)));
        assert.deepEqual(drawn(formula), drawn(formula.replaceAll("Missing!A1", "D1")), `${formula} C1=${c1}`);
      }),
    );
  });
});

const ERROR_CELLS = { name: "Err", data: [[{ v: "=Missing!A1" }]] };
const MY_DRAW = [{ name: "MyDraw", refersTo: "=RAND()" }];
const DRAW_SCRIPT = [0.9, 0.1];
const calculatedS = (data: SourceCell[][], names: typeof MY_DRAW) => new SpreadsheetEngine().calculateWorkbook([{ name: "S", data, names }, ERROR_CELLS])[0];
const drawnIn = (data: SourceCell[][], at: readonly [number, number], names = MY_DRAW) =>
  withScriptedDraws(DRAW_SCRIPT, () => calculatedS(data, names)?.data[at[0]]?.[at[1]] ?? null);

// The samplers and the clock, called in order: the clock frozen, so two calculations a second apart answer alike.
const RECORDED_CALLS = ["LHS", "SAMPLE", "RANDOM.DRAW", "NOW"];
const FROZEN_NOW = 45000.5;
/** What `run` answers, with the samplers and the clock it called, in order. */
function withRecordedCalls<T>(run: () => T): { answer: T; calls: string[] } {
  const calls: string[] = [];
  const originals = RECORDED_CALLS.flatMap((name) => functionRegistry.get(name) ?? []);
  originals.forEach((definition) =>
    functionRegistry.register({
      ...definition,
      handler: (args, context) => (calls.push(definition.name), definition.name === "NOW" ? FROZEN_NOW : definition.handler(args, context)),
    }),
  );
  try {
    return { answer: run(), calls };
  } finally {
    originals.forEach((definition) => functionRegistry.register(definition));
  }
}

/** All sheet S shows with `data` in it (every cell, spill and chart), the draws it takes and the samplers it calls. */
const observedIn = (data: SourceCell[][]) =>
  withRecordedCalls(() =>
    withScriptedDraws(DRAW_SCRIPT, () => {
      const sheet = calculatedS(data, MY_DRAW);
      return { data: sheet?.data, spills: sheet?.spills, sparklines: sheet?.sparklines };
    }),
  );
const ON_MISSING = /missing!/gi;
/** `data` observed as `observedIn` observes it, and again with each missing sheet's cell read on the cell holding its #REF!. */
const drawnBoth = (data: SourceCell[][]) => {
  const onErrorCells = data.map((cells) =>
    cells.map((cell): SourceCell => {
      const text: unknown = isRecord(cell) ? cell["v"] : undefined;
      return typeof text === "string" ? { v: text.replaceAll(ON_MISSING, "Err!") } : cell;
    }),
  );
  assert.ok(JSON.stringify(onErrorCells) !== JSON.stringify(data), "the oracle reads some missing sheet's cell on Err");
  return [observedIn(data), observedIn(onErrorCells)];
};

describe("IFERROR over a missing sheet where the cell's calculation may draw (#870)", () => {
  it("answers the issue's rows", () => {
    assert.deepEqual(drawnIn([[{ v: "=SUM(IFERROR(Missing!A1,1),RAND())" }]], [0, 0]), { answer: 1.9, draws: 1 });
    assert.deepEqual(drawnIn([[{ v: "=IFERROR(Missing!A1,1)+RAND()" }]], [0, 0]), { answer: 1.9, draws: 1 });
    assert.deepEqual(drawnIn([[{ v: "=LET(x,1,SUM(IFERROR(Missing!A1,x)))" }]], [0, 0]), { answer: 1, draws: 0 });
  });

  it("answers as over the cell holding the #REF! through a defined name that draws, or after a literal ending in a backslash", () => {
    ["=SUM(IFERROR(Missing!A1,1),MyDraw)", "=SUM(IFERROR(Missing!A1,7))", '=SUM(IFERROR(Missing!A1,1),LEN("C:\\"),RAND())'].forEach((formula) => {
      const [written, oracle] = drawnBoth([[{ v: formula }]]);
      assert.deepEqual(written, oracle, formula);
    });
  });

  it("answers as over the cell holding the #REF! beside a database call or a chart", () => {
    const beside = (formula: string): SourceCell[][] => [[{ v: "amount" }, { v: "test" }], [{ v: 10 }, { v: "=RAND()>0.5" }], [{ v: 20 }], [{ v: formula }]];
    ["=SUM(IFERROR(Missing!A1,1),DSUM(A1:A3,1,B1:B2))", "=IF(SUM(IFERROR(Missing!A1,1)),SPARKLINE(A2:A3),0)"].forEach((formula) => {
      const [written, oracle] = drawnBoth(beside(formula));
      assert.deepEqual(written, oracle, formula);
    });
  });

  it("answers as over the cell holding the #REF! where a bound name may stand for a built-in, or a sampler is written", () => {
    [
      "=SUM(IFERROR(Missing!A1,1),LET(PI,SUM,PI(LHS(1,1))))",
      "=SUM(IFERROR(Missing!A1,1),LAMBDA(PI,PI(LHS(1,1)))(SUM))",
      "=SUM(IFERROR(Missing!A1,1),LET(x,2,x))",
      "=SUM(IFERROR(Missing!A1,1),IFERROR(ABS(LHS(1,1),2),0))",
      "=SUM(IFERROR(Missing!A1,1),IFERROR(ABS(SAMPLE({1;2},1),2),0))",
      '=SUM(IFERROR(Missing!A1,1),IFERROR(ABS(RANDOM.DRAW("normal",{0,1},1),2),0))',
      "=INDEX((B1:B2,C1:C2),{1;2},1,SUM(IFERROR(Missing!A1,1),IFERROR(ABS(LHS(1,1),2),0)))",
    ].forEach((formula) => {
      const [written, oracle] = drawnBoth([[{ v: formula }]]);
      assert.deepEqual(written, oracle, formula);
    });
  });

  it("calculates a chain of cells as deep as before", () => {
    const CHAIN_LENGTH = 250;
    const data = Array.from({ length: CHAIN_LENGTH }, (_, row) => [{ v: row === CHAIN_LENGTH - 1 ? 1 : `=A${row + 2}+1` }]);
    assert.equal(new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[0], CHAIN_LENGTH);
  });

  it("answers as over the cell holding the #REF! in a database call's computed criteria", () => {
    const data = [
      [{ v: "amount" }, { v: "test" }],
      [{ v: 10 }, { v: "=SUM(IFERROR(Missing!$A$1,1),RAND())>1.5" }],
      [{ v: 20 }],
      [{ v: "=DSUM(A1:A3,1,B1:B2)" }],
    ];
    const [written, oracle] = drawnBoth(data);
    assert.deepEqual(written, oracle);
  });
});

describe("a missing sheet's cell IFERROR catches, read around the catch (#870)", () => {
  it("answers as over the cell holding the #REF! for every reader, shape and draw around the catch", () => {
    const outers = ["SUM(#,RAND())", "#+RAND()", "COUNTA(#,RAND())", "MAX(#,RAND())", "LET(x,1,SUM(#))", "#&IF(RAND()<2,B1,A1)", "ROWS(#)+RAND()"];
    const catches = [
      "IFERROR(@,1)",
      "IFERROR(@,RAND())",
      "IFERROR(COUNT(@),7)",
      "IFERROR(ISREF(@),7)",
      "IFERROR(SUM(@,RAND()),RAND())",
      "IFERROR(IF(FALSE,@,7),1)",
    ];
    const cells = ["Missing!A1", "missing!$A$1"];
    outers.forEach((outer) =>
      catches.forEach((caught) =>
        cells.forEach((cell) => {
          const formula = `=${outer.replace("#", caught.replace("@", cell))}`;
          const [written, oracle] = drawnBoth([[{ v: formula }]]);
          assert.deepEqual(written, oracle, formula);
        }),
      ),
    );
  });

  it("keeps the cells it reads a missing sheet's cells on out of the workbook's sheets", () => {
    ["=IFERROR(Missing!A1,1)+SHEETS()", '=IFERROR(Missing!A1,1)&INFO("numfile")', "=IFERROR(Missing!A1,1)+SHEET()"].forEach((formula) => {
      const [written, oracle] = drawnBoth([[{ v: formula }]]);
      assert.deepEqual(written, oracle, formula);
    });
    ["=IFERROR(SHEET(Missing!A1),7)", "=IFERROR(SHEETS(Missing!A1),7)", '=IFERROR(CELL("address",Missing!A1),7)'].forEach((formula) =>
      assert.deepEqual(drawnIn([[{ v: formula }]], [0, 0]), { answer: 7, draws: 0 }, formula),
    );
  });
});

const WRITTEN: Readonly<Record<string, CellValue>> = { TRUE: true, FALSE: false };

describe("blankChosen with a cell whose emptiness cannot be told", () => {
  const reader = (failure: unknown, untoldCaught: boolean, tables: readonly string[] = []) => ({
    evaluate: (text: string) => (text.includes("Missing!") ? REF_ERROR : (WRITTEN[text] ?? 0)),
    isBuiltIn: () => true,
    mayAnswerTable: (text: string) => tables.includes(text),
    untoldCaught,
    isCellEmpty: (ref: string): boolean => {
      if (ref.startsWith("Missing!")) throw failure;
      return ref === "C1";
    },
  });
  const missing = invalidRefError("Missing!A1");

  it("reads the cell as filled in IFERROR's first argument where untoldCaught", () => {
    assert.equal(blankChosen("IFERROR(Missing!A1,C1)", reader(missing, true)), "C1");
    assert.equal(blankChosen("IFERROR(Missing!A1,7)", reader(missing, true)), null);
    assert.equal(blankChosen("IFERROR(IF(TRUE,Missing!A1,7),C1)", reader(missing, true)), "C1");
  });

  it("catches only in the IFERROR that is the text read, not in one below it", () => {
    assert.throws(() => blankChosen("IF(TRUE,IFERROR(Missing!A1,C1),7)", reader(missing, true)));
    assert.throws(() => blankChosen("IFERROR(B9,IFERROR(Missing!A1,C1))", reader(missing, true)));
    assert.throws(() => blankChosen("IF(FALSE,C1,IFERROR(Missing!A1,C1))", reader(missing, true)));
  });

  it("lets the failure through anywhere else", () => {
    assert.throws(() => blankChosen("IFERROR(Missing!A1,C1)", reader(missing, false)));
    assert.throws(() => blankChosen("IFNA(Missing!A1,C1)", reader(missing, true)));
    assert.throws(() => blankChosen("IF(TRUE,7,Missing!A1)", reader(missing, true)));
    assert.throws(() => blankChosen("IFERROR(B9,Missing!A1)", reader(missing, true)));
    assert.throws(() => blankChosen("IFERROR(TBL,Missing!A1)", reader(missing, true, ["TBL"])));
    assert.throws(() => blankChosen("IFERROR(Missing!A1,C1)", reader(missing, true, ["Missing!A1"])));
  });

  it("lets any failure other than a formula error through", () => {
    assert.throws(() => blankChosen("IFERROR(Missing!A1,C1)", reader(new TypeError("not a formula failure"), true)), TypeError);
  });
});
