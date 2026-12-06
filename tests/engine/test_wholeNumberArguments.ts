// A whole-number argument is read as Excel reads it: most are snapped to a whole number they lie
// within 2^-22 of, then truncated (INDEX's row and column, SEQUENCE's and RANDARRAY's size, DATE's
// and TIME's parts, WEEKDAY's and WEEKNUM's return type, a database field number); the .INTL
// weekend number is only truncated; SMALL's and LARGE's k follow kthAscendingPlace. Expected
// answers are Excel's, as formulon recorded them. The generated check compares a call written with
// a near-whole or fractional argument with the call written with the whole number it is read as;
// rerun one seed with WHOLE_ARGS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { snappedWhole } from "../../src/engine/digitCount.ts";
import { kthAscendingPlace } from "../../src/engine/functions/analysis-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { expectAll, formulaValue, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("snappedWhole", () => {
  it("snaps a value within 2^-22 of a whole number to it, then truncates toward zero", () => {
    assert.equal(snappedWhole(1.9999999), 2);
    assert.equal(snappedWhole(2.0000001), 2);
    assert.equal(snappedWhole(-0.9999999), -1);
    assert.equal(snappedWhole(1.99999977), 2);
  });

  it("truncates a value farther away, and keeps a whole number", () => {
    assert.equal(snappedWhole(1.9999997), 1);
    assert.equal(snappedWhole(1.9), 1);
    assert.equal(snappedWhole(-1.5), -1);
    assert.equal(snappedWhole(3), 3);
    assert.equal(snappedWhole(0), 0);
    assert.ok(Number.isNaN(snappedWhole(Number.NaN)));
  });
});

describe("kthAscendingPlace", () => {
  it("places LARGE's k from the top, snapped, and SMALL's truncated", () => {
    assert.equal(kthAscendingPlace(1, 3, true), 3);
    assert.equal(kthAscendingPlace(1.5, 3, true), 2);
    assert.equal(kthAscendingPlace(1.9999999, 3, true), 2);
    assert.equal(kthAscendingPlace(2.999, 3, false), 2);
    assert.equal(kthAscendingPlace(1.9999999, 3, false), 1);
  });

  it("is #NUM! for a k below 1 (before any snap), above the count, or no values", () => {
    assert.equal(kthAscendingPlace(0.9999999, 3, true), NUM_ERROR);
    assert.equal(kthAscendingPlace(0.5, 3, false), NUM_ERROR);
    assert.equal(kthAscendingPlace(3.0001, 3, false), NUM_ERROR);
    assert.equal(kthAscendingPlace(4, 3, true), NUM_ERROR);
    assert.equal(kthAscendingPlace(1, 0, true), NUM_ERROR);
  });
});

describe("a whole-number argument", () => {
  it("answers as Excel does", () => {
    expectAll([
      ["=INDEX({1;2;3},1.9999999)", 2],
      ["=INDEX({1,2,3},1,1.99999977)", 2],
      ["=COLUMNS(SEQUENCE(1,2.9999999))", 3],
      ["=ROWS(RANDARRAY(2.9999999))", 3],
      ["=WEEKDAY(1,1.9999999)", 7],
      ["=TIME(0,59.9999999,0)*24", 1],
      ["=TIME(1,-0.9999999,0)*1440", 59],
      ["=TIME(0,0,0.99999995)*86400", 1],
      ["=NETWORKDAYS.INTL(DATE(2025,1,1),DATE(2025,1,31),1.9999999)", 23],
      ["=SMALL({10;20;30},2.999)", 20],
      ["=SMALL({10;20;30},1.9)", 10],
      ["=LARGE({10;20;30},0.5)", "#NUM!"],
      ["=LARGE({1,2,3},0.9999999)", "#NUM!"],
      ["=LARGE({5,4,3,2,1},4.9999999)", 1],
    ]);
  });

  it("picks a reference's cell by a snapped row, where INDEX ends a range", () => {
    const rows = [[10], [20], [30]];
    assert.equal(valueBelow(rows, "=SUM(A1:INDEX(A1:A3,1.9999999))"), 30);
    assert.equal(valueBelow(rows, "=ROWS(A1:INDEX(A1:A3,2.9999999))"), 3);
    assert.equal(valueBelow(rows, "=ROWS(A1:INDEX(A1:A3,2.5))"), 2);
  });

  it("names a database field", () => {
    const rows = [
      ["a", "b", "c", "", "a"],
      [1, 2, 3, "", 1],
    ];
    assert.equal(valueBelow(rows, "=DSUM(A1:C2,2.9999999,E1:E2)"), 3);
    assert.equal(valueBelow(rows, "=DSUM(A1:C2,2.5,E1:E2)"), 2);
  });
});

const baseSeed = Number(process.env.WHOLE_ARGS_SEED ?? Date.now() % 1_000_000);
const GENERATED_CASES = 200;
const SNAP_NOISE = 1e-7;
const FAR_NOISE = 3e-7;
const OFFSETS = [0, SNAP_NOISE, -SNAP_NOISE, FAR_NOISE, -FAR_NOISE, 0.5, -0.5];
// Calls taking one whole-number argument, written as text around it.
const CALLS: ((n: string) => string)[] = [
  (n) => `=INDEX({1;2;3;4},${n})`,
  (n) => `=COLUMNS(SEQUENCE(1,${n}))`,
  (n) => `=TIME(1,${n},0)`,
  (n) => `=N(DATE(2024,${n},1))`,
  (n) => `=WEEKDAY(45000,${n})`,
];

describe(`a near-whole argument (seed ${baseSeed})`, () => {
  it("answers as the whole number it is read as", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const call = pick(random, CALLS);
      const value = 1 + Math.floor(random() * 3) + pick(random, OFFSETS);
      const written = call(String(value));
      assert.deepEqual(formulaValue(written), formulaValue(call(String(snappedWhole(value)))), `seed ${baseSeed}: ${written}`);
    });
  });
});
