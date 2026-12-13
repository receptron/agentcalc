// COMBINATIONS, PERMUTATIONS, CARTESIAN, SETUNION, SETINTERSECT, SETDIFF, STIRLING2, BELL and CATALAN,
// which Excel and Google Sheets do not have. Checked exactly against Python's itertools, numpy and sympy
// (fixtures/sets-combinatorics-reference.json, from tests/tools/generate_sets_combinatorics_reference.py),
// then the argument rules both ways, and generated properties, which print their seed; rerun them with
// SETS_COMBINATORICS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { bell, catalan, stirling2 } from "../../src/engine/functions/combinatorial-numbers-math.ts";
import { cartesianRows, combinationRows, permutationRows } from "../../src/engine/functions/combinatorial-enumeration-math.ts";
import { combinations, permutations } from "../../src/engine/functions/integer-math.ts";
import { setColumn } from "../../src/engine/functions/set-operations-math.ts";
import { CALC_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

type Listed = (number | string)[];

interface ReferenceCase {
  formula: string;
  lists: Listed[];
  expected: number | string | Listed[];
}

const isCase = (value: unknown): value is ReferenceCase => isObject(value) && typeof Reflect.get(value, "formula") === "string";
const cases = referenceCases("sets-combinatorics-reference.json", isCase);

/** Each list down its own column from row 1. */
function columnsOf(lists: readonly (readonly StoredCellValue[])[]): StoredCellValue[][] {
  const height = Math.max(1, ...lists.map((list) => list.length));
  return Array.from({ length: height }, (_, row) => (lists.length === 0 ? [""] : lists.map((list) => list[row] ?? "")));
}

const answerOf = (formula: string, lists: readonly (readonly StoredCellValue[])[] = []): CellValue[][] => spilledBeside(formula, columnsOf(lists));
const scalarOf = (formula: string, lists: readonly (readonly StoredCellValue[])[] = []): CellValue => answerOf(formula, lists)[0]?.[0] ?? "";

describe("against itertools, numpy and sympy", () => {
  it("answers every case of the fixture exactly", () => {
    cases.forEach(({ formula, lists, expected }) => {
      const answer = answerOf(formula, lists);
      if (Array.isArray(expected)) assert.deepEqual(answer, expected, formula);
      else assert.equal(answer[0]?.[0], expected, formula);
    });
  });

  it("covers every function, text and numbers, and answers past 2^53", () => {
    ["COMBINATIONS", "PERMUTATIONS", "CARTESIAN", "SETUNION", "SETINTERSECT", "SETDIFF", "STIRLING2", "BELL", "CATALAN"].forEach((name) =>
      assert.ok(
        cases.some((c) => c.formula.startsWith(`=${name}(`)),
        name,
      ),
    );
    assert.ok(cases.some((c) => c.lists.flat().some((v) => typeof v === "string")));
    ["STIRLING2", "BELL", "CATALAN"].forEach((name) =>
      assert.ok(
        cases.some((c) => c.formula.startsWith(`=${name}(`) && c.expected === NUM_ERROR.code),
        name,
      ),
    );
    assert.ok(cases.some((c) => c.formula.startsWith("=SET") && c.expected === CALC_ERROR.code));
  });
});

const WORDS = [["Apple", "pear", "", "Fig"]];

describe("arguments and refusals", () => {
  it("reads the items across each row of the range, blanks left out", () => {
    assert.deepEqual(
      answerOf("=COMBINATIONS(A1:B2,3)", [
        ["a", "c"],
        ["b", ""],
      ]),
      [["a", "b", "c"]],
    );
  });

  it("is #NUM! for k below 1 or past the items, #CALC! for no items, and passes an error cell through", () => {
    ["0", "4", "-1", "0.5"].forEach((k) => assert.equal(scalarOf(`=COMBINATIONS(A1:A4,${k})`, WORDS), NUM_ERROR.code, k));
    assert.equal(scalarOf("=PERMUTATIONS(A1:A4,4)", WORDS), NUM_ERROR.code);
    assert.deepEqual(answerOf("=PERMUTATIONS(A1:A4,2.9)", WORDS), answerOf("=PERMUTATIONS(A1:A4,2)", WORDS));
    assert.equal(scalarOf("=COMBINATIONS(A1:A2,1)", [["", ""]]), CALC_ERROR.code);
    assert.equal(
      scalarOf("=CARTESIAN(A1:A2,B1:B2)", [
        ["a", "b"],
        ["", ""],
      ]),
      CALC_ERROR.code,
    );
    assert.equal(scalarOf("=COMBINATIONS(A1:A2,1)", [["a", "=NA()"]]), NA_ERROR.code);
    assert.equal(scalarOf('=COMBINATIONS(A1:A2,"x")', [["a", "b"]]), VALUE_ERROR.code);
  });

  it("refuses a list past the sheet before building it", () => {
    const twenty = [Array.from({ length: 20 }, (_, i) => i)];
    assert.equal(scalarOf("=PERMUTATIONS(A1:A20,6)", twenty), NUM_ERROR.code);
    assert.equal(scalarOf("=COMBINATIONS(A1:A20,10)", twenty), NUM_ERROR.code);
    assert.equal(scalarOf("=CARTESIAN(A1:A20,A1:A20,A1:A20,A1:A20,A1:A20)", twenty), NUM_ERROR.code);
    const many = Array.from({ length: 2000 }, (_, i) => i);
    assert.equal(combinationRows(many, 2), NUM_ERROR);
    const pairs = combinationRows(many.slice(0, 1000), 2);
    assert.ok(!isSpreadsheetErrorValue(pairs) && pairs.length === combinations(1000, 2));
  });
});

describe("arguments and refusals", () => {
  it("set operations: text without regard to case, numbers never equal to text, the first spelling kept", () => {
    const lists = [
      ["Pear", "apple", '="10"'],
      ["PEAR", 10, "Apple"],
    ];
    assert.deepEqual(answerOf("=SETUNION(A1:A3,B1:B3)", lists), [[10], ["10"], ["apple"], ["Pear"]]);
    assert.deepEqual(answerOf("=SETUNION(A1:A3,B1:B3,FALSE)", lists), [["Pear"], ["apple"], ["10"], [10]]);
    assert.deepEqual(answerOf("=SETINTERSECT(A1:A3,B1:B3)", lists), [["apple"], ["Pear"]]);
    assert.deepEqual(answerOf("=SETDIFF(A1:A3,B1:B3)", lists), [["10"]]);
    assert.deepEqual(
      answerOf("=SETDIFF(A1:A2,B1:B2)", [
        ["x", "y"],
        ["", ""],
      ]),
      [["x"], ["y"]],
    );
    assert.equal(
      scalarOf("=SETINTERSECT(A1:A2,B1:B2)", [
        ["x", "y"],
        ["", ""],
      ]),
      CALC_ERROR.code,
    );
    assert.equal(scalarOf('=SETDIFF(A1:A2,B1:B2,"maybe")', lists), VALUE_ERROR.code);
    assert.equal(
      scalarOf("=SETUNION(A1:A2,B1:B2)", [
        ["x", "y"],
        ["=1/0", ""],
      ]),
      "#DIV/0!",
    );
  });

  it("counts: arguments truncated, a negative one #NUM!, k past n 0", () => {
    assert.equal(scalarOf("=STIRLING2(10.9,3.2)"), scalarOf("=STIRLING2(10,3)"));
    ["=STIRLING2(-1,0)", "=STIRLING2(3,-1)", "=BELL(-1)", "=CATALAN(-2)"].forEach((formula) => assert.equal(scalarOf(formula), NUM_ERROR.code, formula));
    assert.equal(scalarOf("=STIRLING2(3,7)"), 0);
    assert.equal(scalarOf("=CATALAN(1E+300)"), NUM_ERROR.code);
    assert.equal(scalarOf("=BELL(1E+300)"), NUM_ERROR.code);
    assert.equal(scalarOf('=BELL("x")'), VALUE_ERROR.code);
  });
});

const SEED = Number(process.env["SETS_COMBINATORICS_SEED"] ?? Date.now() % 1_000_000);
console.log(`SETS_COMBINATORICS_SEED=${SEED}`);
const TRIALS = 40;
// Every ordering of more items than this passes the sheet.
const MAX_ITEMS = 7;
const SET_SIZE = 12;
const SET_VALUES = 10;

const sizeBelow = (random: Random, limit: number): number => 1 + Math.floor(random() * limit);
const indexesOf = (count: number): number[] => Array.from({ length: count }, (_, index) => index);
/** The first place two rows of numbers differ, compared there; 0 when they do not. */
const compareRows = (left: readonly CellValue[], right: readonly CellValue[]): number => {
  const at = left.findIndex((cell, c) => cell !== right[c]);
  return at < 0 ? 0 : Number(left[at]) - Number(right[at]);
};
const isLexicographic = (rows: readonly (readonly CellValue[])[]): boolean => rows.every((row, r) => r === 0 || compareRows(rows[r - 1] ?? [], row) < 0);

const values = (column: ReturnType<typeof setColumn>): CellValue[] => (isSpreadsheetErrorValue(column) ? [] : column.map((row) => row[0] ?? ""));

describe(`generated properties (SETS_COMBINATORICS_SEED=${SEED})`, () => {
  it("lists exactly COMBIN and PERMUT rows, each distinct, increasing in combinations, in order", () => {
    forTrials(SEED, TRIALS, (random) => {
      const n = sizeBelow(random, MAX_ITEMS);
      const k = sizeBelow(random, n);
      const chosen = combinationRows(indexesOf(n), k);
      const ordered = permutationRows(indexesOf(n), k);
      assert.ok(!isSpreadsheetErrorValue(chosen) && !isSpreadsheetErrorValue(ordered));
      assert.equal(chosen.length, combinations(n, k));
      assert.equal(ordered.length, permutations(n, k));
      assert.ok(chosen.every((row) => row.every((cell, c) => c === 0 || Number(cell) > Number(row[c - 1]))));
      assert.ok(ordered.every((row) => new Set(row).size === k));
      assert.equal(new Set(ordered.map((row) => row.join())).size, ordered.length);
      assert.ok(isLexicographic(chosen) && isLexicographic(ordered));
    });
  });

  it("CARTESIAN has the product of the lengths in rows, the last list varying fastest", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const lists = Array.from({ length: sizeBelow(random, 4) }, () => indexesOf(sizeBelow(random, 5)));
      const rows = cartesianRows(lists);
      assert.ok(!isSpreadsheetErrorValue(rows));
      assert.equal(
        rows.length,
        lists.reduce((product, list) => product * list.length, 1),
      );
      assert.ok(isLexicographic(rows));
    });
  });

  it("the union holds the intersection and the difference, which do not meet", () => {
    forTrials(SEED + 2, TRIALS, (random) => {
      const draw = (): number[] => Array.from({ length: sizeBelow(random, SET_SIZE) }, () => Math.floor(random() * SET_VALUES));
      const [a, b] = [draw(), draw()];
      const union = values(setColumn(a, b, "union", true));
      const both = values(setColumn(a, b, "intersect", true));
      const onlyA = values(setColumn(a, b, "diff", true));
      assert.deepEqual(
        union,
        [...new Set([...a, ...b])].toSorted((x, y) => x - y),
      );
      assert.ok(both.every((value) => !onlyA.includes(value)));
      assert.deepEqual(
        [...both, ...onlyA].toSorted((x, y) => Number(x) - Number(y)),
        [...new Set(a)].toSorted((x, y) => x - y),
      );
    });
  });

  it("BELL(n) is the sum of STIRLING2(n, k), and CATALAN(n) is COMBIN(2n, n)/(n + 1)", () => {
    indexesOf(23).forEach((n) => {
      const parts = indexesOf(n + 1).map((k) => stirling2(n, k));
      assert.equal(
        bell(n),
        parts.reduce<number>((sum, part) => sum + (typeof part === "number" ? part : Number.NaN), 0),
        `n=${n}`,
      );
    });
    indexesOf(30).forEach((n) => assert.equal(catalan(n), Number(combinations(2 * n, n)) / (n + 1), `n=${n}`));
  });
});
