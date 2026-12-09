// GROUPBY's field_relationship: 0 (or left out) keeps the keys a hierarchy, 1 lays them out as a flat table whose
// whole rows sort_order orders. Expected answers are Mac ja-JP Excel's (tests/engine/fixtures/groupby-field-relationship-excel.json).
// The generated check compares field_relationship 1 with a whole-row sort written here; rerun one seed with
// FIELD_RELATIONSHIP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";
import { TOTAL_LABEL } from "../../src/engine/functions/groupByLabels.ts";

describe("GROUPBY field_relationship against Excel's recorded answers", () => {
  recordedCases("groupby-field-relationship-excel.json").forEach((recorded) => {
    it(`${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const KEYS = '{"b","p";"a","q";"b","a";"a","z";"b","q"}';
const VALUES = "{5;2;3;4;1}";
const groupBy = (rest: string): string => `=GROUPBY(${KEYS},${VALUES},SUM,${rest})`;
const firstCell = (rest: string): unknown => formulaValue(groupBy(rest));

describe("reading field_relationship", () => {
  it("takes 0, left out and 1", () => {
    assert.equal(firstCell("0,0,2,,0"), "a");
    assert.equal(firstCell("0,0,2"), "a");
    assert.equal(firstCell("0,0,2,,"), "a");
    assert.equal(firstCell("0,0,2,,1"), "b");
    assert.equal(firstCell("0,0,2,,TRUE"), "b", "TRUE reads as 1, as GROUPBY's other number arguments read it");
  });

  it("refuses any other value with #VALUE!", () => {
    ["2", "-1", '"x"', "0.5", "1.5"].forEach((relationship) => assert.equal(firstCell(`0,0,,,${relationship}`), "#VALUE!", relationship));
  });

  it("refuses subtotals of a flat table, but not of a hierarchy, nor a grand total", () => {
    ["2", "-2", "3"].forEach((depth) => assert.equal(firstCell(`0,${depth},,,1`), "#VALUE!", depth));
    ["2", "-2"].forEach((depth) => assert.notEqual(firstCell(`0,${depth},,,0`), "#VALUE!", depth));
    ["0", "1", "-1"].forEach((depth) => assert.notEqual(firstCell(`0,${depth},,,1`), "#VALUE!", depth));
    assert.equal(firstCell("0,1.9,,,1"), "#VALUE!", "a depth that is not whole");
  });
});

const seed = Number(process.env["FIELD_RELATIONSHIP_SEED"] ?? Date.now() % 1_000_000);
const GENERATED_CASES = 120;
const MAX_ROWS = 7;
const MAX_KEY_WIDTH = 3;
const MAX_VALUE_WIDTH = 2;
const LETTERS = ["a", "b", "c"];
const MAX_VALUE = 9;
const DEPTHS = [0, 1, -1];

interface Generated {
  keys: string[][];
  values: number[][];
  sortOrder: number[];
  depth: number;
}

const randomInt = (random: Random, below: number): number => Math.floor(random() * below);

/** Distinct columns of the answer, keys first; a value column only alone, as Excel takes one. */
function randomSortOrder(random: Random, keyWidth: number, valueWidth: number): number[] {
  const sign = (): number => (random() < 0.5 ? -1 : 1);
  if (random() < 0.25) return [sign() * (keyWidth + 1 + randomInt(random, valueWidth))];
  const columns = Array.from({ length: keyWidth }, (_, index) => index + 1).filter(() => random() < 0.5);
  return columns.toSorted(() => random() - 0.5).map((column) => sign() * column);
}

function generated(random: Random): Generated {
  const rows = 1 + randomInt(random, MAX_ROWS);
  const keyWidth = 1 + randomInt(random, MAX_KEY_WIDTH);
  const valueWidth = 1 + randomInt(random, MAX_VALUE_WIDTH);
  const keys = Array.from({ length: rows }, () => Array.from({ length: keyWidth }, () => pick(random, LETTERS)));
  const values = Array.from({ length: rows }, () => Array.from({ length: valueWidth }, () => randomInt(random, MAX_VALUE + 1)));
  return { keys, values, sortOrder: randomSortOrder(random, keyWidth, valueWidth), depth: pick(random, DEPTHS) };
}

const arrayLiteral = (rows: (string | number)[][]): string =>
  `{${rows.map((row) => row.map((cell) => (typeof cell === "string" ? `"${cell}"` : cell)).join(",")).join(";")}}`;

const formulaOf = ({ keys, values, sortOrder, depth }: Generated): string =>
  `=GROUPBY(${arrayLiteral(keys)},${arrayLiteral(values)},SUM,0,${depth},${sortOrder.length > 0 ? arrayLiteral([sortOrder]) : ""},,1)`;

const sumRows = (rows: number[][], width: number): number[] => Array.from({ length: width }, (_, col) => rows.reduce((sum, row) => sum + (row[col] ?? 0), 0));

/** Each distinct key row, in order of first appearance, with its values summed. */
function summedGroups({ keys, values }: Generated): (string | number)[][] {
  const width = values[0]?.length ?? 0;
  const byKey = new Map<string, number[][]>();
  keys.forEach((key, row) => byKey.set(key.join("\u0000"), [...(byKey.get(key.join("\u0000")) ?? []), values[row] ?? []]));
  return Array.from(byKey, ([joined, rows]) => [...joined.split("\u0000"), ...sumRows(rows, width)]);
}

const compareCells = (left: string | number | undefined, right: string | number | undefined): number =>
  typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));

/** The answer a flat table gives: rows sorted by the named columns in order, then every key ascending; a total row. */
function expectedTable(input: Generated): (string | number)[][] {
  const keyWidth = input.keys[0]?.length ?? 0;
  const byNamed = (left: (string | number)[], right: (string | number)[]): number =>
    input.sortOrder.map((order) => Math.sign(order) * compareCells(left[Math.abs(order) - 1], right[Math.abs(order) - 1])).find((d) => d !== 0) ?? 0;
  const byKeys = (left: (string | number)[], right: (string | number)[]): number =>
    Array.from({ length: keyWidth }, (_, col) => compareCells(left[col], right[col])).find((d) => d !== 0) ?? 0;
  const rows = summedGroups(input).toSorted((left, right) => byNamed(left, right) || byKeys(left, right));
  const total = [TOTAL_LABEL, ...Array.from({ length: keyWidth - 1 }, () => ""), ...sumRows(input.values, input.values[0]?.length ?? 0)];
  return input.depth === 0 ? rows : input.depth > 0 ? [...rows, total] : [total, ...rows];
}

describe(`GROUPBY field_relationship 1 over generated tables (seed ${seed})`, () => {
  it("orders whole rows by the named columns, then the keys ascending", () => {
    const random = seededRandom(seed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const input = generated(random);
      const formula = formulaOf(input);
      assert.deepEqual(spilledBeside(formula, [[""]]), expectedTable(input), `seed ${seed}: ${formula}`);
    });
  });
});
