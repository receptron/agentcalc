// APPEND: worked examples from pandas 3.0.5, the arguments, and generated properties (seed printed;
// APPEND_SEED reruns one).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appended } from "../../src/engine/functions/append-math.ts";
import type { CellArray, CellValue } from "../../src/engine/types.ts";
import { appendOver } from "./appendSheets.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const JAN = [
  ["b", "a", "c"],
  [1, 2, 3],
];
const FEB = [
  ["c", "d", "b"],
  [4, 5, 6],
];
const MAR = [
  ["a", "b"],
  [7, 8],
];

/** The answer cut to `rows` × `columns`. */
const cut = (grid: CellValue[][], rows: number, columns: number): CellValue[][] =>
  Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (_cell, c) => grid[r]?.[c] ?? ""));

describe("worked examples (pandas 3.0.5)", () => {
  it("lines tables up by header, every header in the order first seen (outer, the default)", () => {
    const expected = [
      ["b", "a", "c", "d"],
      [1, 2, 3, ""],
      [6, "", 4, 5],
    ];
    assert.deepEqual(cut(appendOver([JAN, FEB]), 4, 5), [...expected.map((row) => [...row, ""]), ["", "", "", "", ""]]);
    assert.deepEqual(cut(appendOver([JAN, FEB], ', "OUTER"'), 3, 4), expected);
  });

  it("keeps only the headers every table has, in the first table's order (inner)", () => {
    assert.deepEqual(cut(appendOver([JAN, FEB, MAR], ', "inner"'), 5, 2), [
      ["b", ""],
      [1, ""],
      [6, ""],
      [8, ""],
      ["", ""],
    ]);
    assert.deepEqual(cut(appendOver([FEB, JAN], ', "inner"'), 3, 2), [
      ["c", "b"],
      [4, 6],
      [3, 1],
    ]);
  });

  it("stacks tables with one header row as they are, repeated headers included", () => {
    const twice = [
      ["a", "a"],
      [1, 2],
    ];
    assert.deepEqual(cut(appendOver([twice, twice]), 3, 2), [
      ["a", "a"],
      [1, 2],
      [1, 2],
    ]);
    assert.deepEqual(appendOver([twice, MAR]), [["#VALUE!"]]);
  });
});

describe("the arguments", () => {
  it("reads arrays and one table, and a reference last as a table", () => {
    assert.deepEqual(cut(appendOver([JAN, MAR], ',{"d";9}'), 4, 4), [
      ["b", "a", "c", "d"],
      [1, 2, 3, ""],
      [8, 7, "", ""],
      ["", "", "", 9],
    ]);
    assert.deepEqual(cut(appendOver([JAN]), 2, 3), JAN);
    assert.equal(formulaValue('=APPEND({"x";1}, "outer")'), "x");
  });

  it("answers #VALUE! for another join, #CALC! when an inner join shares no header, and passes cells on", () => {
    assert.deepEqual(appendOver([JAN, FEB], ', "left"'), [["#VALUE!"]]);
    assert.deepEqual(appendOver([JAN, [["z"], [1]]], ', "inner"'), [["#CALC!"]]);
    const withError = [
      ["a", "b"],
      ["=1/0", ""],
    ];
    assert.deepEqual(cut(appendOver([withError, MAR]), 3, 2), [
      ["a", "b"],
      ["#DIV/0!", ""],
      [7, 8],
    ]);
  });
});

const TRIALS = 200;
const baseSeed = Number(process.env["APPEND_SEED"] ?? Date.now() % 1_000_000);
console.log(`APPEND_SEED=${baseSeed}`);

const NAMES = ["id", "name", "qty", "price", "Id"];

/** A table with distinct headers drawn from NAMES and a few numbered rows. */
function drawnTable(random: Random): CellArray {
  const header = NAMES.filter(() => random() < 0.5);
  const names = header.length > 0 ? header : [pick(random, NAMES)];
  return [names, ...Array.from({ length: Math.floor(random() * 4) }, () => names.map(() => Math.floor(random() * 100)))];
}

describe("generated tables", () => {
  it("keeps every row, each cell under its own header (outer)", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const tables = Array.from({ length: 1 + Math.floor(random() * 4) }, () => drawnTable(random));
      const answer = appended(tables, "outer");
      assert.ok(Array.isArray(answer), `seed ${baseSeed}`);
      const [header = [], ...rows] = answer;
      assert.equal(
        rows.length,
        tables.reduce((sum, table) => sum + table.length - 1, 0),
        `seed ${baseSeed}`,
      );
      assert.deepEqual(new Set(header), new Set(tables.flatMap((table) => table[0] ?? [])), `seed ${baseSeed}`);
      const sources = tables.flatMap((table) => table.slice(1).map((row) => ({ names: table[0] ?? [], row })));
      sources.forEach(({ names, row }, at) =>
        header.forEach((name, column) => {
          const source = names.indexOf(name);
          assert.equal(rows[at]?.[column], source < 0 ? "" : row[source], `seed ${baseSeed}`);
        }),
      );
    });
  });

  it("keeps the inner join's headers in every table, as a part of the outer join's rows", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const tables = Array.from({ length: 1 + Math.floor(random() * 4) }, () => drawnTable(random));
      const inner = appended(tables, "inner");
      const outer = appended(tables, "outer");
      assert.ok(Array.isArray(outer), `seed ${baseSeed}`);
      if (!Array.isArray(inner)) {
        assert.equal(inner.code, "#CALC!", `seed ${baseSeed}`);
        return assert.ok(!(tables[0]?.[0] ?? []).some((name) => tables.every((table) => (table[0] ?? []).includes(name))), `seed ${baseSeed}`);
      }
      const [innerHeader = []] = inner;
      const [outerHeader = []] = outer;
      innerHeader.forEach((name) =>
        assert.ok(
          tables.every((table) => (table[0] ?? []).includes(name)),
          `seed ${baseSeed}`,
        ),
      );
      inner
        .slice(1)
        .forEach((row, at) =>
          row.forEach((cell, column) => assert.equal(cell, outer[at + 1]?.[outerHeader.indexOf(innerHeader[column] ?? "")], `seed ${baseSeed}`)),
        );
    });
  });
});
