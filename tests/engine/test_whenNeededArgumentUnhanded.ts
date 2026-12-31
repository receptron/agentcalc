// An argument a call reads only when it needs it (ISOMITTED's, XLOOKUP's if_not_found, FILTER's if_empty) is not
// handed ahead when it answers alike again and reading every other argument calculates nothing (a plain literal, or a
// reference to cells written as values): nothing in it is calculated until the call reads it, so a decider reading the
// formula's own cell in an unused fallback leaves the answer alone. Once read, it is handed as before; beside any
// other argument it is handed ahead as before.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

// A1:A3 hold 1, 2, 7 beside 10, 20, 30; the formula is written in A4, so a read of A4 is circular.
const VALUES = [
  [1, 10],
  [2, 20],
  [7, 30],
];
const FORMULA_ROW = VALUES.length;

/** What `formula` answers in A4 below the values. */
function answer(formula: string): CellValue {
  const data = [...VALUES.map((row) => row.map((v) => ({ v }))), [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return sheet?.data[FORMULA_ROW]?.[0] ?? null;
}

/** How often the function `name` is called while `formula` is calculated in A4. */
function callsOf(name: string, formula: string): number {
  const definition = functionRegistry.get(name);
  assert.ok(definition);
  const calls: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (calls.push(1), definition.handler(args, context)) });
  try {
    answer(formula);
    return calls.length;
  } finally {
    functionRegistry.register(definition);
  }
}

/** What row 1 of a sheet holding `row` answers, with how many draws RAND made calculating it. */
function rowWithDraws(row: readonly (string | number)[]): { answers: CellValue[]; draws: number } {
  const definition = functionRegistry.get("RAND");
  assert.ok(definition);
  const draws: number[] = [];
  functionRegistry.register({ ...definition, handler: (args, context) => (draws.push(1), definition.handler(args, context)) });
  try {
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [row.map((v) => ({ v }))] }]);
    return { answers: sheet?.data[0] ?? [], draws: draws.length };
  } finally {
    functionRegistry.register(definition);
  }
}

describe("an unused argument read only when needed", () => {
  it("answers as though its own cell were never read (#998)", () => {
    const cases: readonly (readonly [string, CellValue])[] = [
      ["=ISOMITTED(IF(SUM(LET(x,A3,x)),IF(A4,1,2),A1))", false],
      ["=ISOMITTED(IF(SUM(IF(TRUE,LET(x,A1:A3,x),1)),IF(A4,1,2),A1))", false],
      ["=ISOMITTED(IF(SUM(IF(TRUE,A1:A3,1)),IF(A4,1,2),A1))", false],
      ["=XLOOKUP(1,A1:A3,A1:A3,IF(SUM(A1:A3),IF(A4,1,2),A1))", 1],
      ["=XLOOKUP(1,A1:A3,B1:B3,IF(A4,1,2))", 10],
      ["=SUM(XLOOKUP(2,A1:A3,B1:B3,LET(x,IF(A4,A1,A2),x)))", 20],
      ["=ROWS(FILTER(A1:A3,B1:B3,IF(A1,IF(A4,1,2),A1)))", 3],
    ];
    cases.forEach(([formula, expected]) => assert.deepEqual(answer(formula), expected, formula));
  });

  it("still reads its own cell once the call reads it", () => {
    ["=XLOOKUP(99,A1:A3,B1:B3,IF(A4,1,2))", "=FILTER(A1:A3,C1:C3,IF(A1,IF(A4,1,2),A1))"].forEach((formula) => assert.equal(answer(formula), "#REF!", formula));
  });

  it("is handed as before once the call reads it: a missing sheet beside a catcher in it still answers #REF!", () => {
    [
      "=XLOOKUP(99,A1:A3,B1:B3,IFNA(A1,Nope!A1))",
      "=XLOOKUP(99,A1:A3,A1:A3,IFNA(A1,IF(A1,Nope!A1,A2)))",
      "=SUM(XLOOKUP(99,A1:A3,B1:B3,IFNA(A1,IF(A1,Nope!A1,A2))))",
      "=FILTER(A1:A3,C1:C3,IFNA(A1,IF(A1,Nope!A1,A2)))",
    ].forEach((formula) => assert.equal(answer(formula), "#REF!", formula));
  });

  it("is handed ahead as before beside another argument that is no sole reference or plain literal", () => {
    const cases: readonly (readonly [string, CellValue])[] = [
      ["=XLOOKUP(1,A1,SUM(B1),IF(TRUE,A1,SUM(B1)))", 10],
      ["=COUNTA(XLOOKUP(99,IF(TRUE,Nope!A1),B1))", 1],
      ["=ROWS(FILTER(A1:A3,A1:A3>0,IF(A1,IF(A4,1,2),A1)))", "#REF!"],
    ];
    cases.forEach(([formula, expected]) => assert.deepEqual(answer(formula), expected, formula));
    const drawing: readonly (readonly [string, number])[] = [
      ["=IFERROR(XLOOKUP(99+RAND(),A1:A3,B1:B3,IFNA(A1,Nope!A1)),RAND())", 1],
      ["=IFERROR(FILTER(A1:A3,A1:A3>99+RAND(),IFNA(A1,Nope!A1)),RAND())", 1],
      ["=XLOOKUP(1,A1,A1:A3+RAND(),LET(x,A1,x))", 1],
      ["=XLOOKUP(99,A1:A3+RAND(),A1:A3,LET(x,A1,x))", 1],
    ];
    drawing.forEach(([formula, draws]) => assert.equal(callsOf("RAND", formula), draws, formula));
    assert.deepEqual(answer("=XLOOKUP(1,A1,A1:A3+RAND(),LET(x,A1,x))"), answer("=XLOOKUP(1,A1,A1:A3+RAND(),0)"));
  });

  it("is handed ahead as before beside a reference to a formula, which may loop back to its own cell", () => {
    const loopsDirectly = ["=IFERROR(XLOOKUP(99,A1,B1,IFNA(1,Nope!A1)),42)", "=IFERROR(FILTER(A1,0,IFNA(1,Nope!A1)),42)"];
    loopsDirectly.forEach((formula) => assert.deepEqual(rowWithDraws([formula, 1]).answers, [42, 1], formula));
    assert.equal(rowWithDraws(["=IFERROR(XLOOKUP(99,A1,B1,IFNA(1,Nope!A1)),RAND())", 1]).draws, 1);
    const throughB1 = rowWithDraws(["=XLOOKUP(99,B1,B1,IFNA(1,Nope!A1))", "=IFERROR(A1,RAND())"]);
    assert.equal(throughB1.answers[0], "#REF!");
    assert.equal(typeof throughB1.answers[1], "number");
    assert.equal(throughB1.draws, 1);
  });

  it("calculates nothing in it until it is read, and then as often as it is calculated alone", () => {
    const fallback = "IF(LEN(SPARKLINE({1,2}))=0,A1,A2)";
    const alone = callsOf("SPARKLINE", `=${fallback}`);
    [`=XLOOKUP(1,A1:A3,B1:B3,${fallback})`, `=SUM(XLOOKUP(1,A1:A3,B1:B3,${fallback}))`, `=FILTER(A1:A3,B1:B3,${fallback})`].forEach((formula) =>
      assert.equal(callsOf("SPARKLINE", formula), 0, formula),
    );
    [`=XLOOKUP(9,A1:A3,B1:B3,${fallback})`, `=SUM(XLOOKUP(9,A1:A3,B1:B3,${fallback}))`, `=FILTER(A1:A3,C1:C3,${fallback})`].forEach((formula) =>
      assert.equal(callsOf("SPARKLINE", formula), alone, formula),
    );
  });
});

// Atoms, deciders and the choices nesting them, the own cell A4 among what they read; no union, which a choice holding
// one decides ahead by another path (unionArguments.ts).
const ATOMS = ["1", "A1", "A4", "A1:A3", "B1:B3", "OFFSET(A1,1,0)", "TAKE(A1:A3,1)", "Nope!A1", "#N/A"];
const DECIDERS = ["TRUE", "A1", "A4", "SUM(A1:A3)", "SUM(LET(x,A3,x))", "A1>5", "ISBLANK(A4)"];
const NESTING_DEPTH = 3;
const LEAF_CHANCE = 0.3;

/** A choice nesting choices down to `depth`, each deciding on a decider or a reference that may read A4. */
function fallback(random: Random, depth: number): string {
  if (depth <= 0 || random() < LEAF_CHANCE) return pick(random, ATOMS);
  const [first, second] = [fallback(random, depth - 1), fallback(random, depth - 1)];
  return pick(random, [
    `IF(${pick(random, DECIDERS)},${first},${second})`,
    `CHOOSE(${pick(random, ["1", "2", "A1", "A4"])},${first},${second})`,
    `IFERROR(${first},${second})`,
    `LET(x,${first},x)`,
    `XLOOKUP(${pick(random, ["1", "99"])},A1:A3,B1:B3,${first})`,
  ]);
}

// Each call surely leaves its fallback unread, beside the same call with the fallback an inert 0.
const UNREAD: readonly ((written: string) => string)[] = [
  (written) => `XLOOKUP(1,A1:A3,B1:B3,${written})`,
  (written) => `XLOOKUP(2,A1:A3,A1:A3,${written})`,
  (written) => `FILTER(A1:A3,B1:B3,${written})`,
  (written) => `LET(y,1,ISOMITTED(${written}))`,
  (written) => `LET(y,1,XLOOKUP(1,A1:A3,B1:B3,${written}))`,
];
const READERS = ["", "SUM(", "ROWS(", "ISREF(", "TYPE(", "ISERROR(", 'CELL("address",'];
const SEED = 998;
const TRIALS = 120;

describe("generated unused fallbacks", () => {
  it(`answer as the same call with the fallback an inert 0 (seed ${SEED}, ${TRIALS} trials)`, () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const [call, reader] = [pick(random, UNREAD), pick(random, READERS)];
      const written = (inner: string): string => `=${reader}${call(inner)}${reader === "" ? "" : ")"}`;
      const formula = written(fallback(random, NESTING_DEPTH));
      assert.deepEqual(answer(formula), answer(written("0")), formula);
    });
  });
});
