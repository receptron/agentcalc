// A call lifted over a one-cell array argument answers one cell, as in Excel and as its LET form does, where the cell
// formula draws nothing (#979). The generated check: a draw-free formula answers as `=LET(x,1,<formula>)`, wherever that
// form answers no error. Rerun with ONE_CELL_LIFT_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry, type FunctionDefinition } from "../../src/engine/registry.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const baseSeed = Number(process.env["ONE_CELL_LIFT_SEED"] ?? Date.now() % 1_000_000);
const SAMPLES = 150;
const NESTING = 3;
const FILLED = 99;

// A1 = 1, A2 = 2, A3 = 3, the formula in C1 and C2 holding `below` when given.
function spilled(formula: string, below?: number): CellValue[][] {
  const data = [[{ v: 1 }, { v: "" }, { v: formula }], [{ v: 2 }, { v: "" }, below === undefined ? { v: "" } : { v: below }], [{ v: 3 }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  const column = (sheet?.data ?? []).map((row) => row[2] ?? "");
  return column.filter((cell, row) => row === 0 || (cell !== "" && cell !== null)).map((cell) => [cell]);
}

/** C1's answer, where it spills, and the errors the sheet reports. */
function reported(formula: string): { cells: CellValue[][]; errors: string[][] } {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]] }]);
  const cells = (sheet?.data ?? []).map((row) => row.slice(0, 1)).filter(([cell]) => cell !== "");
  return { cells, errors: (sheet?.errors ?? []).map(({ error, type }) => [error, type]) };
}

/** C1's answer with RANDARRAY answering `draws` in turn, and how many it answered. */
function drawn(formula: string, draws: readonly number[]): { cells: CellValue[][]; draws: number } {
  const randArray = functionRegistry.get("RANDARRAY");
  assert.ok(randArray);
  const queue = [...draws];
  const count = { draws: 0 };
  const scripted: FunctionDefinition = { ...randArray, handler: () => ((count.draws += 1), [[queue.shift() ?? 0]]) };
  functionRegistry.register(scripted);
  try {
    return { cells: spilled(formula), draws: count.draws };
  } finally {
    functionRegistry.register(randArray);
  }
}

/** How many times `name`'s handler runs while C1 holding `formula` is calculated, A2 holding #N/A. */
function runsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const runs = { count: 0 };
  functionRegistry.register({ ...definition, handler: (args, context) => ((runs.count += 1), definition.handler(args, context)) });
  try {
    new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: 1 }, { v: "" }, { v: formula }], [{ v: "=NA()" }]] }]);
    return runs.count;
  } finally {
    functionRegistry.register(definition);
  }
}

const inLet = (formula: string): string => `=LET(x,1,${formula.slice(1)})`;

describe("a call lifted over a one-cell array argument", () => {
  it("answers the issue's table as its LET form, with C2 blank or filled", () => {
    [
      ["=SEQUENCE(SORT(0.8)*2+1)", "=LET(h,SORT(0.8),SEQUENCE(h*2+1))"],
      ["=INDEX(A1:A3,SORT(0.8)<0.5)", "=LET(h,SORT(0.8),INDEX(A1:A3,h<0.5))"],
    ].forEach(([direct = "", bound = ""]) => {
      assert.deepEqual(spilled(direct), [[1]], direct);
      assert.deepEqual(spilled(direct, FILLED), [[1], [FILLED]], direct);
      assert.deepEqual(spilled(direct), spilled(bound), bound);
    });
  });

  it("answers #1011's shapes as their LET forms", () => {
    (
      [
        ["=INDEX(SEQUENCE({2}),SEQUENCE({2}))", 1],
        ["=XLOOKUP(SEQUENCE({2}),SEQUENCE({2}),A1:A2)", 1],
        ["=IF(SEQUENCE({2})=1,SEQUENCE({2},1,7),0)", 7],
        ["=IFS(FALSE,SEQUENCE({2},1,9),SEQUENCE({2})=1,7,TRUE,8)", 7],
        ["=SWITCH(2,1,SEQUENCE({2},1,9),SEQUENCE({2}),4,7)", 7],
        ["=MAKEARRAY(SEQUENCE({2},1,INDEX(A1,1)),1,LAMBDA(i,j,7))", 7],
        ["=SEQUENCE({2})", 1],
        ["=SEQUENCE(INDEX(A3:A3,{0}))", 1],
      ] as const
    ).forEach(([formula, value]) => {
      assert.deepEqual(spilled(formula), [[value]], formula);
      assert.deepEqual(spilled(inLet(formula)), [[value]], formula);
    });
  });

  it("leaves the whole answer to a reader of it whole, and to an argument not lifted", () => {
    assert.deepEqual(spilled("=ROWS(SEQUENCE({3}))"), [[3]]);
    assert.deepEqual(spilled("=IF(TRUE,SEQUENCE({2}))"), [[1], [2]]);
    assert.deepEqual(spilled("=SEQUENCE(2)"), [[1], [2]]);
    assert.deepEqual(spilled("=MAX(SEQUENCE(TAKE(SEQUENCE({2},1,2),2)))"), [[1]]);
  });

  it("reads a formula holding a draw as before", () => {
    assert.deepEqual(drawn("=SEQUENCE(RANDARRAY(1)*2+1)", [0.3, 0.8]), { cells: [[1], [2]], draws: 2 });
    assert.deepEqual(drawn("=SEQUENCE({2})+0*RANDARRAY(1)", [0.5]), { cells: [[1], [2]], draws: 1 });
  });

  it("reads again as before where the lift answers an error, keeping the answer and the report", () => {
    assert.deepEqual(reported("=VLOOKUP(2,{1;3},SEQUENCE(1)/0,FALSE)"), { cells: [["#N/A"]], errors: [] });
    assert.deepEqual(reported('=MATCH({2},{1;3},"x")'), { cells: [["#VALUE!"]], errors: [["Propagated error: #VALUE!", "unknown"]] });
    assert.deepEqual(spilled("=IF(SEQUENCE({2})=1,INDEX({#N/A;3},{0}),7)"), [["#N/A"], [7]]);
    assert.deepEqual(spilled("=INDEX(SEQUENCE({3}),3)"), [[3]]);
  });

  it("reads once a formula answering an error with no lift over a one-cell array", () => {
    ["=ABS(A2)", "=ABS(1/0)", "=IF(TRUE,ABS(A2))", "=CHOOSE(1,ABS(1/0))"].forEach((formula) => assert.equal(runsOf("ABS", formula), 1, formula));
    assert.equal(runsOf("ABS", "=ABS({-2})/0"), 2);
  });
});

const ATOMS = ["1", "2", "0.8", '"x"', "{2}", "{0}", "{1;2}", "{1,2}", "A1", "A1:A3", "A3:A3", "SEQUENCE(1)", "SEQUENCE(2)", "SORT(0.8)", "INDEX(A3:A3,{0})"];
const CALLS: readonly (readonly [string, number])[] = [
  ["SEQUENCE", 1],
  ["SEQUENCE", 3],
  ["ABS", 1],
  ["ROUND", 2],
  ["INDEX", 2],
  ["IF", 3],
  ["IFERROR", 2],
  ["CHOOSE", 3],
  ["MAX", 1],
  ["ROWS", 1],
  ["TAKE", 2],
  ["XLOOKUP", 3],
  ["MOD", 2],
];
const OPERATORS = ["+", "*", "=", "<", "&"];
const [ATOM_SHARE, OPERATOR_SHARE] = [0.3, 0.45];

/** A draw-free formula over the atoms, nested up to `depth` calls or operators. */
function generated(random: Random, depth: number): string {
  const roll = random();
  if (depth <= 0 || roll < ATOM_SHARE) return pick(random, ATOMS);
  if (roll < OPERATOR_SHARE) return `${generated(random, depth - 1)}${pick(random, OPERATORS)}${generated(random, depth - 1)}`;
  const [name, arity] = pick(random, CALLS);
  return `${name}(${Array.from({ length: arity }, () => generated(random, depth - 1)).join(",")})`;
}

const answersError = (cells: CellValue[][]): boolean =>
  cells.some((row) => row.some((cell) => isSpreadsheetErrorValue(cell) || (typeof cell === "string" && cell.startsWith("#"))));

describe(`a draw-free formula over one-cell arrays (seed ${baseSeed})`, () => {
  it("answers as its LET form wherever that form answers no error", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: SAMPLES }, () => `=${generated(random, NESTING)}`).forEach((formula) => {
      const bound = spilled(inLet(formula));
      if (!answersError(bound)) assert.deepEqual(spilled(formula), bound, `${formula} (seed ${baseSeed})`);
    });
  });
});
