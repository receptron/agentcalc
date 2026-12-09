// An approximate match over values of mixed kinds (#210): only values of the lookup value's kind
// count, others and errors are passed over, where they used to be compared by their text.
// The generated checks: the answer is the scan over the target's kind alone, and over values all of
// one kind it is the scan the lookups always did. Rerun with MIXEDLOOKUP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { approximateMatchIndex, compareLookupValues } from "../../src/engine/functions/lookup-math.ts";
import { spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { valueBelow } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const NA = spreadsheetError("#N/A");

describe("approximateMatchIndex", () => {
  it("finds the last value at or below the target in an ascending list", () => {
    assert.equal(approximateMatchIndex([1, 3, 5, 7], 5, 1), 2);
    assert.equal(approximateMatchIndex([1, 3, 5, 7], 6, 1), 2);
    assert.equal(approximateMatchIndex([1, 3, 3, 7], 3, 1), 2);
    assert.equal(approximateMatchIndex(["a", "b", "D"], "c", 1), 1);
    assert.equal(approximateMatchIndex([false, true], true, 1), 1);
  });

  it("finds the last value at or above the target in a descending list", () => {
    assert.equal(approximateMatchIndex([7, 5, 3, 1], 4, -1), 1);
    assert.equal(approximateMatchIndex([7, 5, 3, 1], 5, -1), 1);
  });

  it("passes over values of another kind and errors", () => {
    assert.equal(approximateMatchIndex([1, "a", 3, 7], 5, 1), 2);
    assert.equal(approximateMatchIndex([1, "a", 3, "b"], Number("9.99e307"), 1), 2);
    assert.equal(approximateMatchIndex([1, "a", 3, "b"], "zzz", 1), 3);
    assert.equal(approximateMatchIndex([10, "0"], "0", 1), 1);
    assert.equal(approximateMatchIndex([1, NA, 3], 5, 1), 2);
    assert.equal(approximateMatchIndex([true, 1, "a"], true, 1), 0);
    assert.equal(approximateMatchIndex([7, "a", 3, 1], 5, -1), 0);
  });

  it("is -1 when nothing of the kind is on the target's side, or the list is empty", () => {
    assert.equal(approximateMatchIndex([5, 7], 1, 1), -1);
    assert.equal(approximateMatchIndex(["a", "b"], 1, 1), -1);
    assert.equal(approximateMatchIndex([], 1, 1), -1);
    assert.equal(approximateMatchIndex([1, 2], NA, 1), -1);
  });
});

describe("through MATCH, VLOOKUP and HLOOKUP", () => {
  it("finds the last number among text, as Excel's MATCH(9.99E+307, …) idiom expects", () => {
    const column = [[1], ["a"], [3], [7]];
    assert.equal(valueBelow(column, "=MATCH(5,A1:A4,1)"), 3);
    assert.equal(valueBelow(column, "=MATCH(9.99E+307,A1:A4)"), 4);
    assert.equal(valueBelow([[10], ['="0"']], '=MATCH("0",A1:A2,1)'), 2);
    assert.equal(valueBelow([[7], ["a"], [3], [1]], "=MATCH(5,A1:A4,-1)"), 1);
  });

  it("reads the row of the match", () => {
    assert.equal(
      valueBelow(
        [
          [1, "x"],
          ["a", "y"],
          [3, "z"],
        ],
        "=VLOOKUP(5,A1:B3,2)",
      ),
      "z",
    );
    assert.equal(
      valueBelow(
        [
          [1, "a", 3],
          ["x", "y", "z"],
        ],
        "=HLOOKUP(5,A1:C2,2)",
      ),
      "z",
    );
  });
});

const baseSeed = Number(process.env["MIXEDLOOKUP_SEED"] ?? Date.now() % 1_000_000);
const POOLS: CellValue[][] = [
  [-5, -1, 0, 0.5, 1, 2, 3, 10],
  ["", "a", "B", "b", "c", "10", "zz"],
  [false, true],
];
const ALL: CellValue[] = [...POOLS.flat(), NA];

/** Over values of one kind sorted by `order`: ascending, the last at or below the target; descending,
 *  the first equal to it, else the last above it. */
const sortedAnswerOfOneKind = (values: CellValue[], target: CellValue, order: 1 | -1): number => {
  if (order === -1) {
    const equal = values.findIndex((value) => compareLookupValues(value, target) === 0);
    if (equal !== -1) return equal;
  }
  const stop = values.findIndex((value) => compareLookupValues(value, target) * order > 0);
  return (stop === -1 ? values.length : stop) - 1;
};

describe(`generated (seed ${baseSeed})`, () => {
  it("over values sorted within the target's kind, finds what that kind alone finds; other kinds are passed over", () => {
    const random = seededRandom(baseSeed);
    const pick = <T>(from: T[]): T => {
      const chosen = from[Math.floor(random() * from.length)];
      if (chosen === undefined) throw new Error("nothing to pick from");
      return chosen;
    };
    Array.from({ length: 3000 }).forEach(() => {
      const pool = pick(POOLS);
      const target = pick(pool);
      const order = pick<1 | -1>([1, -1]);
      const mixed = random() < 0.5;
      const ofKind = Array.from({ length: Math.floor(random() * 8) }, () => pick(pool)).toSorted((left, right) => compareLookupValues(left, right) * order);
      const others = ALL.filter((value) => typeof value !== typeof target);
      const values = ofKind.flatMap((value) => (mixed && random() < 0.4 ? [pick(others), value] : [value]));
      const positions = values.flatMap((value, index) => (typeof value === typeof target ? [index] : []));
      const expected = positions[sortedAnswerOfOneKind(ofKind, target, order)] ?? -1;
      const message = `seed ${baseSeed}: ${JSON.stringify(values)} ${String(target)} ${order}`;
      const found = approximateMatchIndex(values, target, order);
      // Equal values split by another kind's are separate runs; the search may settle on either.
      const settlesOnEqual = expected !== -1 && compareLookupValues(values[expected] ?? "", target) === 0;
      if (settlesOnEqual) assert.equal(compareLookupValues(values[found] ?? "", target), 0, message);
      else assert.equal(found, expected, message);
    });
  });
});
