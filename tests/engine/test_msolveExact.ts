// MSOLVE held to the exact solution (BigInt fractions, exactRational.ts) on systems whose rows and right
// sides are spread far across the number range: A = D1·M·D2 with M well conditioned and D1, D2 diagonals of
// powers of two. Equilibration takes D1 off exactly, so D2·X is as accurate as M·D2's solution whatever D1
// and B's size. Scaled partial pivoting chooses rows by their largest entries, so a wide D2 can change the
// pivots and with them the accuracy of the decomposition, which is not what this tests: a dense M has D2 = 1,
// and a wide D2 goes with an M that is upper triangular with its rows shuffled, where each column
// has one candidate pivot, so its unknowns, spread far apart, are found by substitution alone.
// Generated cases print their seed; rerun one with MSOLVE_EXACT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { seededRandom, type Random } from "./seededRandom.ts";
import { solveSystem } from "../../src/engine/functions/linear-algebra-math.ts";
import { timesPowerOfTwo } from "../../src/engine/functions/scaledNumber.ts";
import type { Matrix } from "../../src/engine/functions/matrix-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { absolute, atMostRational, dividedBy, exactSolution, minus, plus, rationalOf, times, type Rational } from "./exactRational.ts";

const GENERATED_CASES = 200;
const MAX_SIDE = 4;
const SMALLEST_NORMAL = 2 ** -1022;
// D1 shifts rows by up to 2^±ROW_SHIFT and, for a triangular M, D2 columns by up to 2^±COLUMN_SHIFT; B's
// entries span 2^±B_SPREAD, its columns shifted by up to 2^±B_SHIFT.
const ROW_SHIFT = 450;
const COLUMN_SHIFT = 450;
const B_SPREAD = 300;
const B_SHIFT = 700;
// D2·X may be off by this share of its largest entry: far above M's rounding, far below a lost digit's.
const TOLERANCE: Rational = rationalOf(2 ** -40);
// Each entry of X is rounded once at the end, by at most half the smallest number below the normal ones.
const LAST_ROUNDING: Rational = rationalOf(2 ** -1074);
const LARGEST: Rational = rationalOf(Number.MAX_VALUE);

const isNormalOrZero = (value: number): boolean => value === 0 || (Math.abs(value) >= SMALLEST_NORMAL && Number.isFinite(value));

const largest = (values: readonly Rational[]): Rational =>
  values.reduce((top, value) => (atMostRational(absolute(value), top) ? top : absolute(value)), rationalOf(0));

/** Column `col` of `answer` against the exact X: max |w·(x − e)| ≤ TOLERANCE · max |w·e| + max w · LAST_ROUNDING. */
function assertColumnClose(answer: Matrix, exact: Rational[][], weights: readonly Rational[], col: number, label: string): void {
  const expected = exact.map((row, r) => times(weights[r] ?? rationalOf(1), row[col] ?? rationalOf(0)));
  const errors = answer.map((row, r) => times(weights[r] ?? rationalOf(1), minus(rationalOf(row[col] ?? 0), exact[r]?.[col] ?? rationalOf(0))));
  const bound = plus(times(TOLERANCE, largest(expected)), times(largest(weights), LAST_ROUNDING));
  assert.ok(atMostRational(largest(errors), bound), label);
}

/** A well-conditioned M: off-diagonal entries in (−1, 1), each diagonal entry larger than its row's others;
 *  zero below the diagonal when `triangular`. */
const conditioned = (random: Random, size: number, triangular: boolean): Matrix =>
  Array.from({ length: size }, (_, r) => {
    const row = Array.from({ length: size }, (_cell, c) => (c === r || (triangular && c < r) || random() < 0.2 ? 0 : random() * 2 - 1));
    const sum = row.reduce((total, value) => total + Math.abs(value), 0);
    return row.map((value, c) => (c === r ? (random() < 0.5 ? -1 : 1) * (sum + 1 + random()) : value));
  });

const randomShifts = (random: Random, size: number, spread: number): number[] => Array.from({ length: size }, () => Math.floor((random() * 2 - 1) * spread));

const randomEntry = (random: Random): number => (random() < 0.15 ? 0 : (random() - 0.5) * 2 ** Math.floor((random() * 2 - 1) * B_SPREAD));

const shuffled = (random: Random, rows: Matrix): Matrix =>
  rows
    .map((row) => ({ row, key: random() }))
    .toSorted((left, right) => left.key - right.key)
    .map(({ row }) => row);

/** D1·M·D2, M dense with D2 = 1 or triangular with its rows shuffled and D2 wide, and D2's exponents. */
function randomMatrix(random: Random, size: number): { a: Matrix; columnShifts: number[] } {
  const triangular = random() < 0.5;
  const rowShifts = randomShifts(random, size, ROW_SHIFT);
  const columnShifts = randomShifts(random, size, triangular ? COLUMN_SHIFT : 0);
  const m = triangular ? shuffled(random, conditioned(random, size, true)) : conditioned(random, size, false);
  return { a: m.map((row, r) => row.map((value, c) => timesPowerOfTwo(value, (rowShifts[r] ?? 0) + (columnShifts[c] ?? 0)))), columnShifts };
}

function randomSystem(random: Random): { a: Matrix; b: Matrix; columnShifts: number[] } {
  const size = 1 + Math.floor(random() * MAX_SIDE);
  const { a, columnShifts } = randomMatrix(random, size);
  const width = 1 + Math.floor(random() * 2);
  const bShifts = randomShifts(random, width, B_SHIFT);
  const b = Array.from({ length: size }, () => Array.from({ length: width }, (_, c) => timesPowerOfTwo(randomEntry(random), bShifts[c] ?? 0)));
  return { a, b, columnShifts };
}

// An entry of a diagonal system is one quotient rounded once: within half a unit of its size, or below the normal
// range, where the grid's step is fixed, within half that step.
const HALF_UNIT: Rational = rationalOf(2 ** -53);
const HALF_SMALLEST: Rational = dividedBy(rationalOf(Number.MIN_VALUE), rationalOf(2));
const SMALLEST_NORMAL_RATIONAL: Rational = rationalOf(SMALLEST_NORMAL);
// A diagonal system's B spans the number range: entries from 2^-FULL_SPAN to 2^FULL_SPAN.
const FULL_SPAN = 1070;

/** One rounding of `value`. */
const entryBound = (value: Rational): Rational =>
  atMostRational(SMALLEST_NORMAL_RATIONAL, absolute(value)) ? times(HALF_UNIT, absolute(value)) : HALF_SMALLEST;

const isEntryClose = (answer: number, value: Rational): boolean => atMostRational(absolute(minus(rationalOf(answer), value)), entryBound(value));

/** Each entry of `answer` within entryBound of the exact entry. */
function assertEntriesClose(answer: Matrix, exact: Rational[][], label: string): void {
  exact.forEach((row, r) => row.forEach((value, c) => assert.ok(isEntryClose(answer[r]?.[c] ?? 0, value), `${label} entry ${r},${c}`)));
}

// The bound alone admits a neighbour of the nearest entry, and both at an exact half step; the contract is one
// IEEE division per entry, so each entry is also compared with the division itself.
/** Each entry of `answer`, for a diagonal `a` with its rows shuffled, as B's entry over A's: Object.is, so the
 *  rounding and the sign of a zero are division's. */
function assertDividedExactly(a: Matrix, b: Matrix, answer: Matrix, label: string): void {
  a.forEach((row, r) => {
    const col = row.findIndex((value) => value !== 0);
    (b[r] ?? []).forEach((value, j) => assert.ok(Object.is(answer[col]?.[j], value / (row[col] ?? 1)), `${label} entry ${col},${j}`));
  });
}

/** MSOLVE's answer to a diagonal `a`·X = `b` (rows shuffled or not), held to the exact solution and to division. */
function assertDiagonalSolved(a: Matrix, b: Matrix, label: string): void {
  const exact = exactSolution(a, b);
  const answer = solveSystem(a, b);
  if (exact === null || isSpreadsheetErrorValue(answer)) return assert.fail(`${label}: expected a finite answer`);
  assertEntriesClose(answer, exact, label);
  assertDividedExactly(a, b, answer, label);
}

describe("the entry bound, on either side of the smallest normal number", () => {
  const steps = (count: number): number => count * Number.MIN_VALUE;
  const isOffBy = (value: number, count: number): boolean =>
    isEntryClose(value + steps(count), rationalOf(value)) || isEntryClose(value - steps(count), rationalOf(value));
  // Two fifths of a grid step past `value`: nearer it than the next step.
  const pastBy = (value: number): Rational => plus(rationalOf(value), times(rationalOf(steps(1)), dividedBy(rationalOf(2), rationalOf(5))));

  [steps(612), SMALLEST_NORMAL - steps(1), SMALLEST_NORMAL, SMALLEST_NORMAL + steps(1)].forEach((value) => {
    it(`accepts ${value} itself and rejects one step from it`, () => {
      assert.ok(isEntryClose(value, rationalOf(value)));
      assert.ok(!isOffBy(value, 1));
    });
  });

  [steps(612), SMALLEST_NORMAL - steps(1), SMALLEST_NORMAL, SMALLEST_NORMAL + steps(1)].forEach((value) => {
    it(`answers a value between steps past ${value} only with the nearer step`, () => {
      assert.ok(isEntryClose(value, pastBy(value)));
      assert.ok(!isEntryClose(value + steps(1), pastBy(value)));
    });
  });
});

describe("MSOLVE against the exact solution", () => {
  it("keeps a solution's smallest entry beside one near the largest number", () => {
    const [a, b] = [
      [
        [1, 0],
        [0, 1],
      ],
      [
        [2 ** 1023, 1],
        [Number.MIN_VALUE, Number.MIN_VALUE],
      ],
    ];
    assert.deepEqual(solveSystem(a, b), b);
  });

  it("rounds a subnormal quotient once when B's column overflows at the solution's own size", () => {
    const a = [
      [0, 0, 1.278741661431958e60, 0],
      [1.3934830702362848e-134, 0, 0, 0],
      [0, -1.4445426243133786e112, 0, 0],
      [0, 0, 0, 2.715232279337608e-124],
    ];
    const b = [[-2.1521500225911177e235], [-2.39069643671902e174], [-7.358460727609339e-212], [-1.0680202888499945e33]];
    assertDiagonalSolved(a, b, "pinned");
  });

  it("answers a solution that the first substitution overflows, not #NUM!", () => {
    const a = [
      [0, 4.356341239165301e-103],
      [1.8504454309038274e-66, -5.493489171586682e102],
    ];
    const b = [[2.2300792056551327e-138], [2.1250081949300176e-260]];
    const exact = exactSolution(a, b);
    const answer = solveSystem(a, b);
    if (exact === null || isSpreadsheetErrorValue(answer)) return assert.fail(JSON.stringify(answer));
    [0, 1].forEach((row) => assertColumnClose([answer[row] ?? []], [exact[row] ?? []], [rationalOf(1)], 0, `row ${row}`));
  });
});

// In each failed seed the small entry of B is below the normal range once its row is scaled, and the column of
// R·B reaches past the largest number, so the column was solved shifted down, on a grid coarser than the answer's.
describe("MSOLVE on the diagonal systems of failed seeds, whose quotients are subnormal", () => {
  it("rounds a subnormal quotient once where B's entry is below the normal range at its row's scale and the column's shift coarsens its grid (seed 371942)", () => {
    const a = [
      [6.837279460873453e45, 0],
      [0, 2.6035114144305885e-39],
    ];
    const b = [
      [2.1538003546206824e-271, 7.020645387830156e242],
      [-4.2061019303890676e269, 4.456195799223482e201],
    ];
    assertDiagonalSolved(a, b, "seed 371942");
  });

  it("rounds a subnormal quotient once where B's entry is below the normal range at its row's scale and the column's shift coarsens its grid (seed 74104)", () => {
    const a = [
      [0, 1.9308334286712187e57, 0, 0],
      [0, 0, 0, -1.48205141693674e43],
      [0, 0, 8.398678794783769e26, 0],
      [6.954883315122303e-62, 0, 0, 0],
    ];
    const b = [
      [4.958108270994482e252, 7.32574976956462e103],
      [-4.478723286139632e-278, -1.1693189067209233e32],
      [-4.0456886349141067e-141, -5.148886170790665e118],
      [-8.622021954819156e246, 2.7096371028298197e62],
    ];
    assertDiagonalSolved(a, b, "seed 74104");
  });
});

// Beside an entry whose column of R·B passes the largest number, so a column-wide shift would round the other.
const NEAR_LARGEST = 1.125 * 2 ** 1023;

describe("MSOLVE on diagonal systems at the smallest normal number and at zero", () => {
  it("answers an exact quotient one step below the smallest normal number as itself", () => {
    const answer = solveSystem(
      [
        [2, 0],
        [0, 0.75],
      ],
      [[2 * (SMALLEST_NORMAL - Number.MIN_VALUE)], [NEAR_LARGEST]],
    );
    assert.ok(!isSpreadsheetErrorValue(answer) && answer[0]?.[0] === SMALLEST_NORMAL - Number.MIN_VALUE);
  });

  it("answers a quotient a third of a step past the smallest normal number plus one as its nearest", () => {
    const a = [
      [1.5, 0],
      [0, 0.75],
    ];
    const b = [[1.5 * SMALLEST_NORMAL + 2 * Number.MIN_VALUE], [NEAR_LARGEST]];
    assertDiagonalSolved(a, b, "above the smallest normal");
    const answer = solveSystem(a, b);
    assert.ok(!isSpreadsheetErrorValue(answer) && answer[0]?.[0] === SMALLEST_NORMAL + Number.MIN_VALUE);
  });

  // A quotient of two numbers falls exactly halfway between neighbours only below the normal range.
  [
    { quotientOf: [Number.MIN_VALUE, 2], nearest: 0 },
    { quotientOf: [-Number.MIN_VALUE, 2], nearest: -0 },
    { quotientOf: [3 * Number.MIN_VALUE, 2], nearest: 2 * Number.MIN_VALUE },
    { quotientOf: [2 * SMALLEST_NORMAL - Number.MIN_VALUE, 2], nearest: SMALLEST_NORMAL },
  ].forEach(({ quotientOf: [dividend, divisor], nearest }) => {
    it(`answers ${dividend} / ${divisor}, exactly halfway, as the even neighbour ${Object.is(nearest, -0) ? "-0" : nearest}`, () => {
      const [a, b] = [[[divisor ?? 1]], [[dividend ?? 0]]];
      assertDiagonalSolved(a, b, "halfway");
      const answer = solveSystem(a, b);
      assert.ok(!isSpreadsheetErrorValue(answer) && Object.is(answer[0]?.[0], nearest));
    });
  });

  it("keeps the sign of a zero in B", () => {
    const identity = [0, 1, 2].map((row) => [0, 1, 2].map((col) => (row === col ? 1 : 0)));
    const answer = solveSystem(identity, [[-0], [SMALLEST_NORMAL], [2 ** 960]]);
    assert.ok(!isSpreadsheetErrorValue(answer) && Object.is(answer[0]?.[0], -0));
  });
});

describe("MSOLVE on a system that is not diagonal, as before", () => {
  it("keeps two small terms that cancel beside a large one, answering exactly 0", () => {
    const [tiny, huge] = [2 ** -960, 2 ** 960];
    const a = [
      [1, 1, 1, tiny],
      [0, 1, 0, 0],
      [0, 0, 1, 0],
      [0, 0, 0, 1],
    ];
    const answer = solveSystem(a, [[huge], [huge], [tiny], [-1]]);
    if (isSpreadsheetErrorValue(answer)) return assert.fail(answer.code);
    [0, huge, tiny, -1].forEach((value, row) => assert.ok(Object.is(answer[row]?.[0], value), `row ${row}`));
  });
});

const baseSeed = Number(process.env["MSOLVE_EXACT_SEED"] ?? Date.now() % 1_000_000);

const fullSpanEntry = (random: Random): number => (random() < 0.5 ? -1 : 1) * (1 + random()) * 2 ** Math.floor((random() * 2 - 1) * FULL_SPAN);

/** A diagonal A with entries spread 2^±ROW_SHIFT and its rows shuffled, and a B spanning the number range. */
function diagonalSystem(random: Random): { a: Matrix; b: Matrix } {
  const size = 1 + Math.floor(random() * MAX_SIDE);
  const diagonal = Array.from({ length: size }, (_, r) =>
    Array.from({ length: size }, (_cell, c) => (c === r ? (random() < 0.5 ? -1 : 1) * (1 + random()) * 2 ** Math.floor((random() * 2 - 1) * ROW_SHIFT) : 0)),
  );
  const width = 1 + Math.floor(random() * 2);
  return { a: shuffled(random, diagonal), b: Array.from({ length: size }, () => Array.from({ length: width }, () => fullSpanEntry(random))) };
}

describe(`MSOLVE against the exact solution on widely scaled systems (seed ${baseSeed})`, () => {
  it("answers D2·X as accurately as M·D2's solution, whatever the scales of the rows, of B and, where they cannot move the pivots, of the columns", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { a, b, columnShifts } = randomSystem(random);
      if (![...a.flat(), ...b.flat()].every(isNormalOrZero)) return;
      const exact = exactSolution(a, b);
      if (exact === null || !exact.flat().every((value) => atMostRational(absolute(value), LARGEST))) return;
      const label = `seed ${baseSeed}: ${JSON.stringify({ a, b })}`;
      const answer = solveSystem(a, b);
      if (isSpreadsheetErrorValue(answer)) return assert.fail(`${label} answered ${answer.code}`);
      const weights = columnShifts.map((shift) => rationalOf(2 ** shift));
      (b[0] ?? []).forEach((_, col) => assertColumnClose(answer, exact, weights, col, label));
    });
  });

  it("answers each entry of a diagonal system within one rounding, however far apart B's entries are", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const { a, b } = diagonalSystem(random);
      if (![...a.flat(), ...b.flat()].every(isNormalOrZero)) return;
      const exact = exactSolution(a, b);
      if (exact === null || !exact.flat().every((value) => atMostRational(absolute(value), LARGEST))) return;
      const label = `seed ${baseSeed}: ${JSON.stringify({ a, b })}`;
      const answer = solveSystem(a, b);
      if (isSpreadsheetErrorValue(answer)) return assert.fail(`${label} answered ${answer.code}`);
      assertEntriesClose(answer, exact, label);
      assertDividedExactly(a, b, answer, label);
    });
  });
});
