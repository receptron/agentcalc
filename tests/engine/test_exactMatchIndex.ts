import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exactMatchIndex, isIndexableCell } from "../../src/engine/exactMatchIndex.ts";
import { isSameLookupValue } from "../../src/engine/functions/lookup-math.ts";
import { isStoredValueSource } from "../../src/engine/rangeReading.ts";
import { calculateWorkbook } from "../../src/engine/index.ts";
import type { CellValue, SheetData } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

// Texts that compare equal or not (case, accents, ignorable controls), texts that read as numbers,
// and the numbers they read as, which they must not match.
const CELLS: readonly (string | number)[] = [
  0,
  -0,
  1,
  10,
  16,
  2.5,
  -3,
  1e21,
  "10",
  " 10 ",
  "1e1",
  "0x10",
  "",
  " ",
  "abc",
  "ABC",
  "ábc",
  "ábc",
  "ab\u0001c",
  "b",
  "Infinity",
  "2.50",
];
const LOOKUPS: readonly CellValue[] = [...CELLS, Infinity, Number.NaN, "zzz", "ÁBC"];
const RUNS = 400;
const MAX_CELLS = 12;
const BASE_SEED = 559;

/** The position the lookups' scan finds, from the first cell (1) or the last (-1). */
function scannedPosition(cells: readonly CellValue[], lookupValue: CellValue, direction: 1 | -1): number {
  const matches = (cell: CellValue): boolean => isSameLookupValue(cell, lookupValue, "characters");
  return direction === 1 ? cells.findIndex(matches) : cells.findLastIndex(matches);
}

const generatedCells = (random: Random): (string | number)[] => Array.from({ length: 1 + Math.floor(random() * MAX_CELLS) }, () => pick(random, CELLS));

describe("exactMatchIndex", () => {
  it("finds the first or the last of duplicates", () => {
    const index = exactMatchIndex(["a", "b", "A", "b"]);
    assert.equal(index.position("A", 1, "characters"), 0);
    assert.equal(index.position("a", -1, "characters"), 2);
    assert.equal(index.position("c", 1, "characters"), -1);
  });

  it("finds a number among numbers and a text among texts only, as the scan does", () => {
    const index = exactMatchIndex(["x", " 10 ", 10, "", "10"]);
    assert.equal(index.position(10, 1, "characters"), 2);
    assert.equal(index.position("10", 1, "characters"), 4);
    assert.equal(index.position(" 10 ", 1, "characters"), 1);
    assert.equal(index.position(0, 1, "characters"), -1);
    assert.equal(index.position("", 1, "characters"), 3);
  });

  it("leaves a wildcard text, a logical value and an error to the scan", () => {
    const index = exactMatchIndex(["abc", 1]);
    assert.equal(index.position("a*", 1, "characters"), undefined);
    assert.equal(index.position("a?c", 1, "characters"), undefined);
    assert.equal(index.position(true, 1, "characters"), undefined);
    assert.equal(index.position(null, 1, "characters"), undefined);
  });

  it("indexes texts and numbers only", () => {
    assert.deepEqual(
      [1, "a", true, null].map((value) => isIndexableCell(value)),
      [true, true, false, false],
    );
  });

  it("answers what the scan answers, over generated cells and values", () => {
    Array.from({ length: RUNS }, (_, run) => BASE_SEED + run).forEach((seed) => {
      const random = seededRandom(seed);
      const cells = generatedCells(random);
      const index = exactMatchIndex(cells);
      LOOKUPS.forEach((lookupValue) =>
        ([1, -1] as const).forEach((direction) => {
          const expected = scannedPosition(cells, lookupValue, direction);
          assert.equal(
            index.position(lookupValue, direction, "characters"),
            expected,
            `seed ${seed}: ${JSON.stringify(cells)} ${String(lookupValue)} ${direction}`,
          );
        }),
      );
    });
  });
});

const valuesOf = (sheets: SheetData[], name: string): unknown[][] => calculateWorkbook(sheets).find((sheet) => sheet.name === name)?.data ?? [];

describe("isStoredValueSource", () => {
  it("accepts a typed text or number and refuses blanks and formulas", () => {
    const sources: unknown[] = [10, "abc", { v: "x" }, undefined, null, "", { v: "=1+1" }, "=5"];
    assert.deepEqual(
      sources.map((source) => isStoredValueSource(source)),
      [true, true, true, false, false, false, false, false],
    );
  });
});

describe("lookups over a range of stored values", () => {
  const table: SheetData = {
    name: "T",
    data: [
      ["k1", 1],
      ["K2", 2],
      ["k1", 3],
      ["10", 4],
    ],
  };

  it("find the first, or the last searching from the end, and match texts and numbers loosely", () => {
    const lookups: SheetData = {
      name: "L",
      data: [
        [
          { v: '=VLOOKUP("k1",T!A1:B4,2,FALSE)' },
          { v: '=XLOOKUP("K1",T!A1:A4,T!B1:B4,,0,-1)' },
          { v: "=MATCH(10,T!A1:A4,0)" },
          { v: '=XMATCH("k*",T!A1:A4,2,-1)' },
        ],
      ],
    };
    assert.deepEqual(valuesOf([table, lookups], "L")[0], [1, 3, 4, 3]);
  });

  it("read what a table spilled into the range before it is found", () => {
    const spilling: SheetData = { name: "T", data: [[{ v: "=SEQUENCE(3,1,9)" }], [null], [null], [12]] };
    const lookups: SheetData = { name: "L", data: [[{ v: "=MATCH(10,T!A2:A4,0)" }, { v: "=MATCH(12,T!A2:A4,0)" }, { v: "=XLOOKUP(11,T!A2:A4,T!A2:A4)" }]] };
    assert.deepEqual(valuesOf([spilling, lookups], "L")[0], [1, 3, 11]);
  });
});
