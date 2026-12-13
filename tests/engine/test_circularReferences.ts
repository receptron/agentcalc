// A circular reference (#467): every cell on a loop is #REF!, as Google Sheets shows it, and cells
// reading one take the error. Before, the cell closing the loop read 0 and the others calculated from
// it, so the numbers depended on which cell was reached first.
// The generated check: a cell is #REF! exactly when it lies on a cycle of the references or reaches
// one. Rerun with CIRCULAR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { circularLoops } from "../../src/engine/circularLoops.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CalculatedSheet, CellValue, SheetData, StoredCellValue } from "../../src/engine/types.ts";
import { seededRandom } from "./seededRandom.ts";

const reads = (edges: Record<string, string[]>): Map<string, Set<string>> => new Map(Object.entries(edges).map(([key, read]) => [key, new Set(read)]));

const sorted = (loops: string[][]): string[][] => loops.map((loop) => [...loop].toSorted()).toSorted((a, b) => (a[0] ?? "").localeCompare(b[0] ?? ""));

describe("circularLoops", () => {
  it("finds no loop where nothing reads back", () => {
    assert.deepEqual(circularLoops(reads({})), []);
    assert.deepEqual(circularLoops(reads({ a: ["b"], b: ["c"], d: ["a", "c"] })), []);
  });

  it("finds a loop of two, of three, and a cell reading itself", () => {
    assert.deepEqual(sorted(circularLoops(reads({ a: ["b"], b: ["a"] }))), [["a", "b"]]);
    assert.deepEqual(sorted(circularLoops(reads({ a: ["b"], b: ["c"], c: ["a"] }))), [["a", "b", "c"]]);
    assert.deepEqual(circularLoops(reads({ a: ["a"] })), [["a"]]);
  });

  it("leaves out a cell that only reads a loop, and keeps loops apart", () => {
    assert.deepEqual(sorted(circularLoops(reads({ a: ["b"], b: ["a"], r: ["a"], c: ["d"], d: ["c"] }))), [
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  it("includes a cell on the loop that is reached only after the rest of it is done", () => {
    // a reads b then c; c reads b, which b finished before: c is still on a -> c -> b -> a.
    assert.deepEqual(sorted(circularLoops(reads({ a: ["b", "c"], b: ["a"], c: ["b"] }))), [["a", "b", "c"]]);
  });
});

const sheetOf = (rows: StoredCellValue[][], name = "S"): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });
const calculated = (sheets: SheetData[]): CalculatedSheet[] => new SpreadsheetEngine().calculateWorkbook(sheets);
const firstRow = (rows: StoredCellValue[][]): CellValue[] => calculated([sheetOf(rows)])[0]?.data[0] ?? [];

describe("a circular reference", () => {
  it("is #REF! in every cell of the loop, and in a cell reading it", () => {
    assert.deepEqual(firstRow([["=B1+1", "=A1+1", "=A1*2", 5]]), ["#REF!", "#REF!", "#REF!", 5]);
    assert.deepEqual(firstRow([["=B1+1", "=C1+1", "=A1+1"]]), ["#REF!", "#REF!", "#REF!"]);
  });

  it("is #REF! for a cell reading itself, directly or through a range holding it", () => {
    assert.deepEqual(firstRow([["=A1+1"]]), ["#REF!"]);
    assert.deepEqual(firstRow([["=SUM(A1:B1)", 5]]), ["#REF!", 5]);
  });

  it("is found through INDIRECT and OFFSET", () => {
    assert.deepEqual(firstRow([['=INDIRECT("B1")', "=A1"]]), ["#REF!", "#REF!"]);
    assert.deepEqual(firstRow([["=OFFSET(A1,0,1)", "=A1"]]), ["#REF!", "#REF!"]);
  });

  it("is found through a LET name and a LAMBDA argument", () => {
    assert.deepEqual(firstRow([["=LET(x,B1,x+1)", "=A1"]]), ["#REF!", "#REF!"]);
    assert.deepEqual(firstRow([["=LAMBDA(x,x+1)(B1)", "=A1"]]), ["#REF!", "#REF!"]);
    assert.deepEqual(firstRow([["=LET(f,LAMBDA(x,x+1),f(B1))", "=A1"]]), ["#REF!", "#REF!"]);
  });

  it("is found through a cell a table spills into", () => {
    // A1 reads C1, which B1's table spills into, and B1 reads A1.
    const [result] = calculated([sheetOf([["=C1", "=HSTACK(A1,1)", ""]])]);
    assert.deepEqual(result?.data[0]?.slice(0, 2), ["#REF!", "#REF!"]);
    assert.equal(result?.circularLoops?.[0]?.length, 2);
  });

  it("is caught by IFERROR as any error is", () => {
    assert.deepEqual(firstRow([["=B1", "=A1", "=IFERROR(A1,9)"]]), ["#REF!", "#REF!", 9]);
  });

  it("is found across sheets, and listed with its cells", () => {
    const sheets = [sheetOf([["=B!A1"]], "A"), sheetOf([["=A!A1+1"], ["=A1"]], "B")];
    const [first, second] = calculated(sheets);
    assert.deepEqual([first?.data, second?.data], [[["#REF!"]], [["#REF!"], ["#REF!"]]]);
    assert.deepEqual(first?.circularLoops, [
      [
        { sheet: "A", row: 0, col: 0 },
        { sheet: "B", row: 0, col: 0 },
      ],
    ]);
  });
});

describe("a circular reference", () => {
  it("reports one circular error for each cell of the loop", () => {
    const [result] = calculated([sheetOf([["=B1", "=A1", 1]])]);
    assert.deepEqual(
      result?.errors.map((error) => [error.type, error.cell.col]),
      [
        ["circular", 0],
        ["circular", 1],
      ],
    );
  });

  it("is found whole when it is too deep for one calculation to read it all", () => {
    // Every cell reads the whole column: the first calculation runs out of stack before every read.
    const cells = 500;
    const [result] = calculated([sheetOf(Array.from({ length: cells }, () => ["=SUM(A:A)"]))]);
    assert.ok(result?.data.every((row) => row[0] === "#REF!"));
    assert.equal(result?.circularLoops?.flat().length, cells);
    assert.equal(result?.errors.length, cells);
  });

  it("is not there without a loop: no list, and the cells calculate as before", () => {
    const [result] = calculated([sheetOf([["=B1+1", 2, "=SUM(A1:B1)"]])]);
    assert.deepEqual(result?.data[0], [3, 2, 5]);
    assert.equal(result?.circularLoops, undefined);
    assert.ok(result && !("circularLoops" in result));
  });
});

/** Which cells each cell reads, at random: some read none, so not every graph has a loop. */
function randomReads(random: () => number, size: number): number[][] {
  return Array.from({ length: size }, () => Array.from({ length: Math.floor(random() * 3) }, () => Math.floor(random() * size)));
}

/** The cells that reach themselves, and the cells that reach any of those, worked out from the reads alone. */
function expectedErrors(graph: number[][]): boolean[] {
  const reaches = (from: number): Set<number> => {
    const seen = new Set<number>();
    const walk = (cell: number): void =>
      (graph[cell] ?? []).forEach((next) => {
        if (seen.has(next)) return;
        seen.add(next);
        walk(next);
      });
    walk(from);
    return seen;
  };
  const onLoop = graph.map((_, cell) => reaches(cell).has(cell));
  return graph.map((_, cell) => onLoop[cell] === true || [...reaches(cell)].some((other) => onLoop[other]));
}

const COLUMNS = "ABCDEFGH";
const formulaOf = (read: number[]): string => `=1${read.map((cell) => `+${COLUMNS[cell]}1`).join("")}`;

const baseSeed = Number(process.env["CIRCULAR_SEED"] ?? Date.now() % 1_000_000);

describe(`generated references (seed ${baseSeed})`, () => {
  it("a cell is #REF! exactly when it is on a loop or reaches one", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 300 }).forEach(() => {
      const graph = randomReads(random, 2 + Math.floor(random() * 6));
      const row = firstRow([graph.map(formulaOf)]);
      const expected = expectedErrors(graph);
      const shape = `seed ${baseSeed}: ${JSON.stringify(graph)} -> ${JSON.stringify(row)}`;
      row.forEach((value, cell) => assert.equal(value === "#REF!", expected[cell], shape));
    });
  });
});
