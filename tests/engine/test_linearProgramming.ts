// LINPROG and MILP, which Excel and Google Sheets do not have. Checked against scipy 1.18.1 (fixtures/linprog-reference.json,
// from tests/tools/generate_linprog_reference.py): the objective always, x and the duals where the optimum is unique, the
// status exactly. Then the argument rules both ways, the work budget, and generated properties, which print their seed;
// rerun one with LINPROG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { LINEAR_WORK_BUDGET, solveLinearProgram, type LinearProgramSpec, type VariableBound } from "../../src/engine/functions/linear-program-math.ts";
import { boundsArg, integralityArg, rowsArg } from "../../src/engine/functions/linear-program-args.ts";
import { BLANK_ELEMENT } from "../../src/engine/blankElement.ts";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// The issue pins the objective, a unique x and the duals to this, relative to max(1, |value|).
const PINNED = 1e-9;
const SEED = Number(process.env["LINPROG_SEED"] ?? 20261213);
const TRIALS = 300;
// How far a generated optimum may break a constraint, or lose to a sampled feasible point, relative to its size.
const FEASIBLE = 1e-9;
const SAMPLED_POINTS = 40;

interface ReferenceCase {
  kind: "linprog" | "milp";
  label: string;
  formula: string;
  status: number;
  x?: number[];
  fun?: number;
  ineqlin?: number[];
  eqlin?: number[];
  unique?: boolean;
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");
const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) && typeof Reflect.get(value, "formula") === "string" && typeof Reflect.get(value, "status") === "number";

const cases = referenceCases("linprog-reference.json", isReferenceCase);
const spilled = (formula: string): CellValue[] => spilledBeside(formula, [[""]]).flat();
const near = (actual: CellValue | undefined, expected: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= PINNED * Math.max(1, Math.abs(expected));

function checkReference(each: ReferenceCase): void {
  const answer = spilled(each.formula);
  if (each.status !== 0) return assert.deepEqual(answer, ["#NUM!"]);
  const x = isNumbers(each.x) ? each.x : [];
  assert.ok(near(answer[x.length], each.fun ?? Number.NaN), `objective ${String(answer[x.length])} vs ${String(each.fun)}`);
  if (each.unique !== true) return;
  const duals = each.kind === "linprog" ? [...(each.ineqlin ?? []), ...(each.eqlin ?? [])] : [];
  const expected = [...x, each.fun ?? 0, ...duals];
  assert.equal(answer.length, expected.length);
  expected.forEach((value, at) => assert.ok(near(answer[at], value), `entry ${at}: ${String(answer[at])} vs ${value}`));
}

describe("LINPROG and MILP against scipy 1.18.1", () => {
  cases.forEach((each) => {
    it(`${each.kind} ${each.label}`, () => checkReference(each));
  });
  it("holds unique, tied, infeasible and unbounded cases", () => {
    assert.ok(cases.some((each) => each.unique === false));
    assert.ok(cases.some((each) => each.status === 2) && cases.some((each) => each.status === 3));
  });
});

/** A bound cell as a plain number, blank for none. */
const plainBound = (cell: CellValue, none: number): number => (cell === "" ? none : Number(cell));

describe("LINPROG and MILP arguments", () => {
  const expectations: [string, unknown[]][] = [
    ["=LINPROG({1,1})", [0, 0, 0]],
    ["=LINPROG({-1})", ["#NUM!"]],
    ["=LINPROG({1,1}, , , , , -2)", [-2, -2, -4]],
    ["=LINPROG({-1,-1}, , , , , {0,3})", [3, 3, -6]],
    ['=LINPROG({1,-1}, , , , , {1,"inf";"-inf",4})', [1, 4, -3]],
    ["=LINPROG({1}, , , , , 0, TRUE)", [0, 0]],
    ["=LINPROG({-1,-2}, {1,1;1,3}, {4,6})", [3, 1, -5]],
    ["=LINPROG({-1,-2}, {1,1;1,3}, {4;6}, , , , TRUE)", [3, 1, -5, -0.5, -0.5]],
    ["=LINPROG({1,2}, , , {1,1}, {2}, , TRUE)", [2, 0, 2, 1]],
    ["=MILP({-1,-1}, {2,1;1,2}, {4.5;4.5}, , , , {1,0})", [1, 1.75, -2.75]],
    ["=MILP({1}, , , {2}, {1}, {0,5}, 1)", ["#NUM!"]],
    ["=MILP({-1}, {1}, {2.5})", [2.5, -2.5]],
    ["=MILP({-1}, {1}, {2.5}, , , , 1)", [2, -2]],
    ["=MILP({1}, , , , , {0.5,3.5}, 1)", [1, 1]],
    ["=LINPROG({1,2}, {1,1,1}, {4})", ["#VALUE!"]],
    ["=LINPROG({1,2}, {1,1}, {4;5})", ["#VALUE!"]],
    ["=LINPROG({1,2}, {1,1})", ["#VALUE!"]],
    ["=LINPROG({1,2}, , {4})", ["#VALUE!"]],
    ["=LINPROG({1,2}, , , {1,1})", ["#VALUE!"]],
    ["=LINPROG({1,2;3,4})", ["#VALUE!"]],
    ['=LINPROG({"a",1})', ["#VALUE!"]],
    ["=LINPROG({TRUE,1})", ["#VALUE!"]],
    ["=LINPROG({1,1}, , , , , {1,2,3})", ["#VALUE!"]],
    ['=LINPROG({1,1}, , , , , {"inf",3})', ["#VALUE!"]],
    ['=LINPROG({1,1}, , , , , {0,"-inf"})', ["#VALUE!"]],
    ['=LINPROG({1}, , , , , {"constructor",5})', ["#VALUE!"]],
    ['=LINPROG({1}, , , , , {"__proto__",5})', ["#VALUE!"]],
    ['=LINPROG({1}, , , , , {0,"constructor"})', ["#VALUE!"]],
    ['=MILP({1}, , , , , {"__proto__",5})', ["#VALUE!"]],
    ["=LINPROG({1,1}, , , , , {2,1})", ["#NUM!"]],
    ["=LINPROG({1}, , , , , TRUE)", ["#VALUE!"]],
    ['=LINPROG({1}, , , , , {"3",5})', ["#VALUE!"]],
    ['=LINPROG({1}, , , , , "inf")', ["#VALUE!"]],
    ["=LINPROG({1}, , , , , {-1E+308,2})", ["#NUM!"]],
    ["=LINPROG({-1}, , , , , {-1E+308,2})", [2, -2]],
    ["=LINPROG({1}, , , , , NA())", ["#N/A"]],
    ["=MILP({1}, , , , , {0.2,0.8}, 1)", ["#NUM!"]],
    ["=LINPROG(0,,,{1;1},{0;1},{0,1E10})", ["#NUM!"]],
    ["=LINPROG(0,,,{1;1},{0;1},{0,10})", ["#NUM!"]],
    ["=LINPROG(0,,,1E-10,1E-8)", [100, 0]],
    ["=LINPROG(0,,,1,100)", [100, 0]],
    ["=MILP(0,,,{1;1},{0;1},{0,1E10},1)", ["#NUM!"]],
    ["=MILP(0,,,1E-10,1E-8,,1)", [100, 0]],
    ["=LINPROG(-1E-12,,,,,{0,1})", [1, -1e-12]],
    ["=LINPROG(-1,{1E-12},{1})", [1e12, -1e12]],
    ["=LINPROG({-1,0},{1E-12,1;1E-12,-1},{1;1})", [1e12, 0, -1e12]],
    ["=MILP({-1E-12,-2E-12},{1,1},{1.5},,,,{1,1})", [0, 1, -2e-12]],
    ["=MILP({-3E-12,-3E-12,-1E-12},{7,6,6;2,7,2;3,5,6},{20.5;12.5;14.5},,,,1)", [2, 1, 0, -9.000000000000001e-12]],
    ["=LINPROG({1E12,-1},{0,1},{3})", [0, 3, -3]],
    ["=LINPROG({1E12,-1})", ["#NUM!"]],
    ["=LINPROG({-1,0},{1,1E12;1,0},{1;10})", [1, 0, -1]],
    ["=LINPROG({0,0},{1,0},{2},{1,-1E12},{1})", [1, 0, 0]],
    ["=LINPROG({-1,0},{1,1E12;1,1E12},{2;1})", [1, 0, -1]],
    ["=LINPROG({0,0},{0,1},{1},{1,0;1,-0.01},{1E10;10000000015})", ["#NUM!"]],
    ["=LINPROG(0,,,{1;1},{1E10;10000000015})", ["#NUM!"]],
    ["=LINPROG(0,,,{1;1},{1E308;1.5E308})", ["#NUM!"]],
    ["=LINPROG(0,,,{1;1},{1E308;1E308})", [1e308, 0]],
    ["=LINPROG({0,-1},,,{1,1;1,1.0000000000001},{1;1.0000000001})", [0, 1, -1]],
    ["=LINPROG({-1,-2},{1E-17,-1;1,1;0,1},{0;2;1},,,,TRUE)", [1, 1, -3, 0, -1, -1]],
    ["=LINPROG({-1,-2},{1E-17,-1;1,1},{0;2},,,,TRUE)", [0, 2, -4, 0, -2]],
    ["=LINPROG({0,0,0},,,{1,0,0;1E7,1,0;0,1E7,1;0,0,1;0,0,1},{1;10000001;10000001;1;2})", ["#NUM!"]],
    ["=LINPROG({0,0,0},,,{1,1,-1},1E-11,{1E6,1E6;1E-11,1E-11;1E6,1E6})", [1e6, 1e-11, 1e6, 0]],
    ["=LINPROG({0,0,0},,,{1,1,-1},1,{1E6,1E6;1E-11,1E-11;1E6,1E6})", ["#NUM!"]],
    ["=LINPROG({-1,-1},{1E-12,-1E300;1,0;0,1},{0;1;1})", [1, 1, -2]],
    ["=LINPROG({-1,-1},{3,5E-324;3,5E-324;0,1},{3;3;1},,,,TRUE)", [1, 1, -2, -1 / 3, 0, -1]],
    ["=LINPROG({0,0},,,{1,0;1,1},{1E308;1E308})", [1e308, 0, 0]],
    ["=LINPROG(0,-1E308,0,1,2)", [2, 0]],
    ["=LINPROG(0,,,,,{-9E307,9E307})", [-9e307, 0]],
    ["=MILP({0,-1E-10},{-2,1;1,1},{0;1.5},,,,{1,0})", [1, 0.5, -5e-11]],
    ["=MILP({-3,-3,-1,1E8},{7,6,6,0;2,7,2,0;3,5,6,0},{20.5;12.5;14.5},,,,1)", [2, 1, 0, 0, -9]],
    ["=LINPROG({0,0,-1E-12},,,{1,0,1;0,1,1E12},{2E-12;0})", [2e-12, 0, 0, 0]],
    ["=LINPROG({0,0,0,0},,,{1,0,0,0;1E7,1,0,0;0,1E7,1,0;0,0,1,0;0,0,1,0;0,0,0,1E-12},{1;10000001;10000001;1;2;1})", ["#NUM!"]],
    ["=LINPROG({-1,0},{1,0},2,{1E-12,-1},1E-12)", [2, 1e-12, -2]],
    ["=LINPROG({-1E-12,0},{-1,0},1,{-1E-12,1;0,-1},{0;0})", [0, 0, 0]],
    ["=LINPROG({-1E6,0},{1,1E12;1,1E12},{1000000.0005;1000000},,,,TRUE)", [1000000, 0, -1000000000000, 0, -1000000]],
    ["=LINPROG({0,0},{1,1E-30},1E21,{1,0;1E-20,1E308},{1E20;1})", [1e20, 0, 0]],
    ["=LINPROG({0,0},{1,1E-30},1E21,{1,0;1E-20,1E308},{1E20;2},{0,1E30;0,0})", ["#NUM!"]],
    ["=LINPROG({0,0,0},,,{1,1,1},1E-11,{1E6,1E6;1E-11,1E-11;-1E6,-1E6})", [1e6, 1e-11, -1e6, 0]],
    ["=LINPROG({0,0,0},,,{1,1,1},1,{1E6,1E6;1E-11,1E-11;-1E6,-1E6})", ["#NUM!"]],
    ["=LINPROG({0,0,0,0,1},,,{1,1,1,1,1},1,{1E40,1E40;1E20,1E20;-1E20,-1E20;-1E40,-1E40;0,10})", [1e40, 1e20, -1e20, -1e40, 1, 1]],
    ["=LINPROG({0,0,0,0},,,{1,1,1,1},1,{1E40,1E40;1E20,1E20;-1E20,-1E20;-1E40,-1E40})", ["#NUM!"]],
    ["=LINPROG({0,0,1},,,{1,1,1},1,{1E150,1E150;-1E150,-1E150;0,10})", [1e150, -1e150, 1, 1]],
    ["=LINPROG({0,0},,,{1,1},1,{1E150,1E150;-1E150,-1E150})", ["#NUM!"]],
    ["=LINPROG(0,,,0.3,3,{10,10})", [10, 0]],
    ["=LINPROG(0,,,0.3,3.1,{10,10})", ["#NUM!"]],
    ["=MILP({1E18,1,-1E18,-1},{0,-1024,0,1;0,1024,0,1},{0;1024.5},{1,1,0,0;0,1,1,0},{1;1},,{0,1,0,0})", [1, 0, 1, 0, 0]],
    ["=MILP({1,1}, , , , , , 2)", ["#VALUE!"]],
    ["=MILP({1,1}, , , , , , {1,1,1})", ["#VALUE!"]],
    ['=MILP({1,1}, , , , , , "x")', ["#VALUE!"]],
  ];
  expectations.forEach(([formula, expected]) => {
    it(formula, () => assert.deepEqual(spilled(formula), expected));
  });

  it("spills down a column when c is one", () => {
    assert.deepEqual(spilledBeside("=LINPROG({1;1}, , , , , 2)", [[""]]), [[2], [2], [4]]);
  });

  it("keeps a better whole point that differs only where cancelling fixed costs do not", () => {
    const answer = spilled("=MILP({0,-1E-10,1,-1},{-2,1,0,0;1,1,0,0},{0;1.5},{0,0,1,0;0,0,0,1},{1;1},,{1,0,0,0})");
    [1, 0.5, 1, 1].forEach((value, at) => assert.ok(near(answer[at], value), JSON.stringify(answer)));
    const fun = answer[4];
    assert.ok(typeof fun === "number" && Math.abs(fun + 5e-11) <= 1e-17, JSON.stringify(answer));
  });

  it("solves a feasible program with a redundant zero equality", () => {
    const answer = spilled("=LINPROG({0,0,0},,,{-2,1,3;4,2,-1;5,-4,-2;0,0,1},{-1;6;1;0})");
    [1, 1, 0, 0].forEach((value, at) => assert.ok(near(answer[at], value), JSON.stringify(answer)));
  });

  it("reads blank cells in c, A and b as 0 and answers an error cell", () => {
    const rows = [
      [-1, -2, ""],
      [1, "", 4],
      [1, 3, 6],
    ];
    assert.deepEqual(spilledBeside("=LINPROG(A1:B1, A2:B3, C2:C3)", rows).flat(), [4, 0.6666666666666666, -5.333333333333333]);
    assert.deepEqual(spilledBeside("=LINPROG(A1:B1, A2:B3, C1:C2)", rows).flat(), [0, 1.3333333333333333, -2.6666666666666665]);
    assert.deepEqual(spilledBeside("=LINPROG(A1:B1, A2:B3, C2:C3)", [[-1, "=NA()", ""], ...rows.slice(1)]).flat(), ["#N/A"]);
  });

  it('reads a referenced blank bound cell as no bound, as a literal "-inf" / "inf" is', () => {
    const rows = [["", "", 5]];
    assert.deepEqual(spilledBeside("=LINPROG({1}, , , , , A1:B1)", rows).flat(), spilledBeside('=LINPROG({1}, , , , , {"-inf","inf"})', rows).flat());
    assert.deepEqual(spilledBeside("=LINPROG({1}, , , , , A1:B1)", rows).flat(), ["#NUM!"]);
    assert.deepEqual(spilledBeside("=LINPROG({1}, , , , , A1)", rows).flat(), ["#NUM!"]);
    assert.deepEqual(spilledBeside("=MILP({1}, , , , , A1:B1)", rows).flat(), ["#NUM!"]);
    assert.deepEqual(spilledBeside("=LINPROG({-1}, , , , , B1:C1)", rows).flat(), [5, -5]);
    // A blank read as 0 answers differently here: an upper bound of 0 holds x at 0, a lower of 0 is above −5.
    assert.deepEqual(spilledBeside("=LINPROG({-1}, , , , , A1:B1)", rows).flat(), ["#NUM!"]);
    assert.deepEqual(spilledBeside("=LINPROG({-1}, , , , , A1:B1)", [["", -5]]).flat(), [-5, 5]);
  });

  it("reads a blank bound from a call such as TAKE as no bound too", () => {
    const rows = [["", "", 5]];
    assert.deepEqual(spilledBeside("=LINPROG({-1}, , , , , TAKE(A1:B1,1))", rows).flat(), ["#NUM!"]);
    assert.deepEqual(spilledBeside("=MILP({-1}, , , , , TAKE(A1:B1,1))", rows).flat(), ["#NUM!"]);
    assert.deepEqual(spilledBeside("=LINPROG({-1}, , , , , TAKE(B1:C1,1))", rows).flat(), [5, -5]);
  });

  it("reads a function's bare name as a bounds argument as a value, not as cells: #VALUE!, as before blanks were kept", () => {
    ["DAYS360", "ATAN2"].forEach((name) => assert.deepEqual(spilledBeside(`=LINPROG({1}, , , , , ${name})`, [[""]]).flat(), ["#VALUE!"], name));
  });

  it("reads the bounds' shapes and integrality's directly", () => {
    assert.deepEqual(boundsArg([[3]], 2, plainBound), [
      { lower: 3, upper: Infinity },
      { lower: 3, upper: Infinity },
    ]);
    assert.deepEqual(boundsArg([["", 5]], 1, plainBound), [{ lower: -Infinity, upper: 5 }]);
    assert.equal(boundsArg([[1, 2, 3]], 1, plainBound), VALUE_ERROR);
    assert.equal(boundsArg([], 1, plainBound), VALUE_ERROR);
    assert.deepEqual(integralityArg([[1]], 3), [true, true, true]);
    assert.deepEqual(integralityArg([[0], [1]], 2), [false, true]);
    assert.deepEqual(integralityArg([[BLANK_ELEMENT]], 1), [false]);
    assert.equal(integralityArg([[""]], 1), VALUE_ERROR);
    assert.equal(integralityArg([[0.5]], 1), VALUE_ERROR);
    assert.deepEqual(rowsArg(undefined, undefined, 2), { coefficients: [], rhs: [] });
    assert.equal(rowsArg([[1, 2]], undefined, 2), VALUE_ERROR);
    assert.equal(rowsArg([[1, 2]], [[1, 2]], 2), VALUE_ERROR);
  });
});

/** Jeroslow's program: 2·Σx = n with n odd has no whole answer, and branch and bound must try very many boxes to learn it. */
const jeroslow = (n: number): LinearProgramSpec => ({
  c: Array.from({ length: n }, () => 0),
  inequalities: { coefficients: [], rhs: [] },
  equalities: { coefficients: [Array.from({ length: n }, () => 2)], rhs: [n] },
  bounds: Array.from({ length: n }, () => ({ lower: 0, upper: 1 })),
  whole: Array.from({ length: n }, () => true),
});

describe("LINPROG and MILP work budget", () => {
  it("stops a search past the budget with #NUM!, having metered no more than the budget and one pivot", () => {
    const spent = { cells: 0, largest: 0 };
    const answer = solveLinearProgram(jeroslow(41), (cells) => {
      spent.cells += cells;
      spent.largest = Math.max(spent.largest, cells);
    });
    assert.equal(answer, NUM_ERROR);
    assert.ok(spent.cells > LINEAR_WORK_BUDGET && spent.cells <= LINEAR_WORK_BUDGET + spent.largest, `${spent.cells}`);
  });

  it("meters each pivot as its tableau's cells, so a branch's added rows cost more than the root's", () => {
    const pivots: number[] = [];
    solveLinearProgram(jeroslow(5), (cells) => (cells > 0 ? pivots.push(cells) : undefined));
    assert.ok(Math.max(...pivots) > (pivots[0] ?? Infinity), JSON.stringify(pivots.slice(0, 5)));
  });

  it("ends a whole search on free whole variables whose relaxation is feasible and has no whole point", () => {
    const formula = '=MILP({-3,-4,-1,-1},{3,5,-1,-1},{2},{1,-2,-1,0;5,-1,-4,0},{-2.5;5},{"-inf","inf";-1,"inf";"-inf","inf";2,4},{1,0,1,0})';
    assert.deepEqual(spilled(formula), ["#NUM!"]);
  });
});

/** A generated program: up to four variables in small boxes (some open on one side), up to four rows of each kind. */
function generatedProgram(random: Random): LinearProgramSpec {
  const integer = (low: number, high: number): number => low + Math.floor(random() * (high - low + 1));
  const n = integer(1, 4);
  const row = (): number[] => Array.from({ length: n }, () => integer(-4, 6));
  const rows = (count: number, low: number, high: number): LinearProgramSpec["inequalities"] => ({
    coefficients: Array.from({ length: count }, row),
    rhs: Array.from({ length: count }, () => integer(low, high)),
  });
  const box = (): VariableBound => {
    const lower = integer(-3, 1);
    return random() < 0.2 ? { lower, upper: Infinity } : { lower, upper: lower + integer(0, 5) };
  };
  const whole = Array.from({ length: n }, () => random() < 0.4);
  return { c: row(), inequalities: rows(integer(0, 4), -2, 12), equalities: rows(integer(0, 1), -2, 6), bounds: Array.from({ length: n }, box), whole };
}

// A generated row or objective is scaled by 2^k for k up to this either way: far past where an absolute tolerance holds.
const SHIFT = 60;

/** Each row and its right side times its power of two. */
const scaledRows = (rows: LinearProgramSpec["inequalities"], powers: number[]): LinearProgramSpec["inequalities"] => ({
  coefficients: rows.coefficients.map((weights, at) => weights.map((weight) => weight * (powers[at] ?? 1))),
  rhs: rows.rhs.map((value, at) => value * (powers[at] ?? 1)),
});

const dot = (a: number[], b: number[]): number => a.reduce((total, value, at) => total + value * (b[at] ?? 0), 0);

/** Whether x meets every row, box and whole-number mark, within FEASIBLE of each row's size. */
function feasible(spec: LinearProgramSpec, x: number[]): boolean {
  const size = (weights: number[], rhs: number): number => Math.max(1, Math.abs(rhs), ...weights.map((w, at) => Math.abs(w * (x[at] ?? 0))));
  const below = spec.inequalities.coefficients.every(
    (w, at) => dot(w, x) <= (spec.inequalities.rhs[at] ?? 0) + FEASIBLE * size(w, spec.inequalities.rhs[at] ?? 0),
  );
  const equal = spec.equalities.coefficients.every(
    (w, at) => Math.abs(dot(w, x) - (spec.equalities.rhs[at] ?? 0)) <= FEASIBLE * size(w, spec.equalities.rhs[at] ?? 0),
  );
  const boxed = spec.bounds.every((b, at) => (x[at] ?? 0) >= b.lower - FEASIBLE && (x[at] ?? 0) <= b.upper + FEASIBLE);
  return below && equal && boxed && spec.whole.every((whole, at) => !whole || Number.isInteger(x[at]));
}

/** Whole points in each box (a finite stand-in for an open side), the generated program's candidates to beat. */
function sampledPoints(spec: LinearProgramSpec, random: Random): number[][] {
  const coordinate = (b: VariableBound, whole: boolean): number => {
    const upper = Number.isFinite(b.upper) ? b.upper : b.lower + 8;
    const value = b.lower + random() * (upper - b.lower);
    return whole || random() < 0.5 ? Math.round(value) : value;
  };
  return Array.from({ length: SAMPLED_POINTS }, () => spec.bounds.map((b, at) => coordinate(b, spec.whole[at] === true)));
}

describe(`LINPROG and MILP properties (seed ${SEED}; rerun with LINPROG_SEED=<seed>)`, () => {
  it("answers a feasible x whose objective is c·x and no sampled feasible point beats; #NUM! only when none is feasible or it is unbounded", () =>
    forTrials(SEED, TRIALS, (random) => {
      const spec = generatedProgram(random);
      const answer = solveLinearProgram(spec);
      const candidates = sampledPoints(spec, random).filter((point) => feasible(spec, point));
      const bounded = spec.bounds.every((b) => Number.isFinite(b.upper));
      if (isSpreadsheetErrorValue(answer)) return assert.ok(!bounded || candidates.length === 0, JSON.stringify(spec));
      assert.ok(feasible(spec, answer.x), JSON.stringify({ spec, x: answer.x }));
      assert.equal(answer.fun, dot(spec.c, answer.x) === 0 ? 0 : dot(spec.c, answer.x));
      assert.ok([...answer.x, answer.fun].every((value) => !Object.is(value, -0)));
      const slack = FEASIBLE * Math.max(1, Math.abs(answer.fun));
      candidates.forEach((point) => assert.ok(dot(spec.c, point) >= answer.fun - slack, JSON.stringify({ spec, point, x: answer.x })));
    }));

  it("answers the same with any row or the objective scaled by a power of two: the status, a feasible x, the objective times its power", () =>
    forTrials(SEED, TRIALS, (random) => {
      const spec = generatedProgram(random);
      const power = (): number => 2 ** (Math.floor(random() * (2 * SHIFT + 1)) - SHIFT);
      const [below, equal, cost] = [spec.inequalities.rhs.map(power), spec.equalities.rhs.map(power), power()];
      const scaled = {
        ...spec,
        c: spec.c.map((weight) => weight * cost),
        inequalities: scaledRows(spec.inequalities, below),
        equalities: scaledRows(spec.equalities, equal),
      };
      const [answer, again] = [solveLinearProgram(spec), solveLinearProgram(scaled)];
      const context = JSON.stringify({ spec, below, equal, cost });
      if (isSpreadsheetErrorValue(answer) || isSpreadsheetErrorValue(again)) return assert.deepEqual(again, answer, context);
      assert.ok(feasible(scaled, again.x) && feasible(spec, again.x), context);
      const size = Math.max(Math.abs(answer.fun), Math.abs(dot(spec.c.map(Math.abs), again.x.map(Math.abs))));
      assert.ok(Math.abs(again.fun / cost - answer.fun) <= FEASIBLE * size, context);
    }));

  it("answers the same through the formula as through the rule", () => {
    assert.deepEqual(formulaValue("=INDEX(LINPROG({-1,-2}, {1,1;1,3}, {4;6}), 1, 3)"), -5);
  });
});
