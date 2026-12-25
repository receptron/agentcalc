// A sandwich covariance keeps a small variance beside larger terms that cancel (#525) where the caller's source allows
// exact scores and the design is within their work budget: every variance is then a sum of squares in the
// coefficients' coordinates, the scores formed exactly before they are rounded; a weighted fit's from its unwhitened
// data and weights, a panel's with effects from its data with the effects taken out exactly, IV2SLS's from both stages
// exactly. A Gram entry past the pieces budget is summed with Dot2's accuracy. Past the work budget the arithmetic is
// main's. The reference diagonals are exact rationals from tests/tools/generate_covariance_cancellation_reference.py.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { robustCovariance, type RobustType } from "../../src/engine/functions/robust-covariance-math.ts";
import { scoreCovariance, type ScoreRule } from "../../src/engine/functions/cluster-hac-covariance-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { ivInputs } from "../../src/engine/functions/iv-exact-scores-math.ts";
import { effectsInputs } from "../../src/engine/functions/panel-exact-scores-math.ts";
import { PIECES_ROW_BUDGET } from "../../src/engine/functions/score-rows-math.ts";

const HC_TYPES: readonly RobustType[] = ["hc0", "hc1", "hc2", "hc3"];
// HC2 and HC3 divide by 1 − h, whose own rounding the leverages carry.
const RELATIVE_TOLERANCE = { plain: 1e-13, leveraged: 1e-6 };
const HAC_LAGS = 1;
const ISSUE_SMALL = 2 ** -30;
const GROUP_SIZE = 3;
const LARGE_OFFSET = 2 ** 40;
// Scores of ±1e154 in a window of two cancel; alone at the ends each squares to 1e308 over the window's 2.
const HALF_LARGE = 5e153;
const LARGE_VARIANCE = 1e308;
// Each start puts the clustered Wald test's three group scores at zero and an opposite pair.
const RANK_ONE_STARTS = [7, 10, 18, 32, 48];
// Rows 5 and 6 alone carry the cross term, far below the variances the other rows give.
const HUGE_RESIDUAL = 6e150;
const TINY_RESIDUAL = 6e-50;
// The issue's constant: half the first cell's residual in each of two clusters, times CRV1's 2·7/4.
const ISSUE_CONSTANT_ERROR = Math.sqrt(1.75) * ISSUE_SMALL;

interface Case {
  columns: number[][];
  residuals: number[];
  groups: number[];
  diagonals: Record<string, number[]>;
}
interface WeightedCase {
  columns: number[][];
  ys: number[];
  weights: number[];
  groups: number[];
  diagonals: Record<string, number[]>;
}
interface PanelCase {
  effects: string;
  columns: number[][];
  ys: number[];
  entities: number[];
  times: number[];
  diagonals: Record<string, number[]>;
}
interface IvCase {
  exog: number[][];
  endog: number[][];
  instruments: number[][];
  ys: number[];
  groups: number[];
  diagonals: Record<string, number[]>;
}
const hasArrays = (value: unknown, keys: readonly string[]): boolean =>
  typeof value === "object" &&
  value !== null &&
  keys.every((key) => Array.isArray(Reflect.get(value, key))) &&
  typeof Reflect.get(value, "diagonals") === "object";
const isCase = (value: unknown): value is Case => hasArrays(value, ["columns", "residuals", "groups"]);
const isWeightedCase = (value: unknown): value is WeightedCase => hasArrays(value, ["columns", "ys", "weights", "groups"]);
const isPanelCase = (value: unknown): value is PanelCase =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, "effects") === "string" && hasArrays(value, ["columns", "ys", "entities", "times"]);
const isIvCase = (value: unknown): value is IvCase => hasArrays(value, ["exog", "endog", "instruments", "ys", "groups"]);
const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/covariance-cancellation-reference.json", import.meta.url), "utf8"));
const fixtureList = (key: string): unknown => (typeof fixture === "object" && fixture !== null ? Reflect.get(fixture, key) : undefined);
const read = fixtureList("cases");
const weightedRead = fixtureList("weighted");
if (!Array.isArray(read) || !read.every(isCase)) throw new Error("covariance-cancellation fixture is malformed");
if (!Array.isArray(weightedRead) || !weightedRead.every(isWeightedCase)) throw new Error("covariance-cancellation weighted fixture is malformed");
const CASES: Case[] = read;
const WEIGHTED_CASES: WeightedCase[] = weightedRead;
const panelRead = fixtureList("panel");
if (!Array.isArray(panelRead) || !panelRead.every(isPanelCase)) throw new Error("covariance-cancellation panel fixture is malformed");
const PANEL_REFERENCE: PanelCase[] = panelRead;
const ivRead = fixtureList("iv");
if (!Array.isArray(ivRead) || !ivRead.every(isIvCase)) throw new Error("covariance-cancellation IV fixture is malformed");
const IV_REFERENCE: IvCase[] = ivRead;
// IV2SLS's cov_type for each IV reference diagonal; the clusters are column B's.
const IV_COVARIANCES: Record<string, string> = { robust: '"robust"', clustered: '"clustered",B1:B{n}' };
// PANELOLS's cov_type for each panel reference diagonal; the clusters are the entities.
const PANEL_COVARIANCES: Record<string, string> = { robust: '"robust"', clustered: '"clustered",C1:C{n}' };
// WLS's cov_type for each reference diagonal; HAC with one lag and the n / (n − k) correction.
const WLS_COVARIANCES: Record<string, string> = {
  hc0: '"hc0"',
  hc1: '"hc1"',
  hc2: '"hc2"',
  hc3: '"hc3"',
  cluster: '"cluster",F1:F{n}',
  hac: `"hac:${HAC_LAGS}",TRUE`,
};

/** The diagonal of a covariance, or a failure naming the case. */
function diagonalOf(covariance: unknown, label: string): number[] {
  if (!Array.isArray(covariance) || isSpreadsheetErrorValue(covariance)) throw new Error(`${label}: no covariance`);
  return covariance.map((row: unknown, j) => (Array.isArray(row) ? Number(row[j]) : Number.NaN));
}

function assertNear(found: number[], expected: number[] | undefined, tolerance: number, label: string): void {
  assert.ok(expected, label);
  expected.forEach((value, j) =>
    assert.ok(Math.abs((found[j] ?? Number.NaN) - value) <= tolerance * Math.abs(value), `${label} [${j}]: ${found[j]} vs ${value}`),
  );
}

const clusterRule = ({ groups }: Case): ScoreRule => ({ kind: "cluster", groups, count: new Set(groups).size });

// x₁ = [a, a, b, b], x₂ = [0, 0, c, c], y = [d, −d, 0, 0], no constant: x₂'s HC0 error is b·d/(√2·a·c) at any equal
// weight, though at a weight of 2^240 the whitened x₁ scales b, read unwhitened, below the subnormals.
const SCALED_COLUMNS = { a: 2 ** 180, b: 2 ** -775, c: 2 ** -358, d: 2 ** 120 };
const SCALED_WEIGHTS = [2 ** 236, 2 ** 240];
const SCALED_ERROR = Math.SQRT1_2 * 2 ** -477;
// Columns whose scores span too far to share a shift in every Gram entry, and whose doubles' HC middle underflows; b
// moved by UNDERFLOW_SHIFT leaves that middle finite but its numerator lost.
const TINY_COLUMNS = { a: 2 ** -240, b: 2 ** -273, c: 2 ** -300, d: 2 ** -720 };
const UNDERFLOW_SHIFT = 13;
// The powers of a, b, t, c and d in amplifiedRows.
const AMPLIFIED_POWERS = [-240, -273, -32, -580, -1000];
// The slopes whose HC0 variances amplifiedRows keeps positive.
const AMPLIFIED_SLOPES = 2;
// y/16 pairs ±2^-543·v whose squares sum, over HALFWAY_VALUES, to half the smallest double exactly.
const HALFWAY_UNIT = 2 ** -539;
const HALFWAY_VALUES = [1, 2, 3, 13, 29];
const HALFWAY_ROWS = 16;
// Scores 2^-530 times carriedScores' values on CARRIED_ROWS rows; CARRY_BITS spans the target's bits.
const CARRIED_UNIT = 2 ** -530;
const CARRIED_ROWS = 256;
const CARRY_BITS = 53;
// Few enough rows that every Gram entry is summed from exact pieces.
const FEW_ROWS = 16;
const CODE_OF_A = "A".charCodeAt(0);
// A weighted perfect fit has residuals of exactly 0 however its whitened products round.
const PERFECT_WLS_ROWS = [1, 2, 3, 4].map((y, row) => [y, row, row + 1, (row % 2) + 1]);
const WLS_RULES = ['"hc0"', '"hac:1"', '"cluster",D1:D4'];
// Each triple's residuals [1, −2, 1] have both moments 0; a diagonal block of this size and value takes the design past
// the budget without touching the triples.
const CANCELLING_TRIPLE = [
  [2, 1, 0],
  [-1, 1, 1],
  [2, 1, 2],
];
// Demeaning by entity rounds thirds in y and x on their own; a perfect fit, and a cluster whose residuals [1, −2, 1] are
// orthogonal to x, have scores of 0.
const PANEL_X = [0, 0, 1, 0, 1, 2];
// Rows of sums past any design's exact-scores budget.
const PAST_BUDGET_SUMS = 2 ** 40;
const PANEL_ENTITIES = [1, 1, 1, 2, 2, 2];
// A slope whose demeaned products leave the doubles' robust variance short of 0.
const ROBUST_SLOPE = 5;
const PANEL_CASES = [
  { ys: PANEL_X.map((x) => ROBUST_SLOPE * x), rule: '"robust"' },
  { ys: PANEL_X.map((x) => 3 * x), rule: '"clustered",C1:C6' },
  { ys: [0, 0, 3, 1, 1, 7], rule: '"clustered",C1:C6' },
];
// Each cluster's structural moment is 6 − 5β = 0 at β = 6/5, though the residuals round.
const IV_OUTCOMES = [0, 3, 3, 0, 0, 0, 3, 3, 0, 0];
const IV_REGRESSORS = [1, 0, 2, 1, 1, 1, 0, 2, 1, 1];
// y = 3x instrumented by x + 1 with no constant: every structural residual is 0.
const IV_PERFECT_X = [1, 2, 3, 4];
const IV_PERFECT_SLOPE = 3;
const BLOCK_SIZE = 30;
const BLOCK_VALUE = 0.1;

/** Two cancelling triples in one group, then a diagonal block of zero outcomes in another. */
function pastBudgetRows(): number[][] {
  const triples = [...CANCELLING_TRIPLE, ...CANCELLING_TRIPLE].map((row) => [...row, ...Array.from({ length: BLOCK_SIZE }, () => 0), 1]);
  const block = Array.from({ length: BLOCK_SIZE }, (_, j) => [0, 0, 0, ...Array.from({ length: BLOCK_SIZE }, (_cell, l) => (l === j ? BLOCK_VALUE : 0)), 2]);
  return [...triples, ...block];
}

describe("a sandwich covariance beside cancelling terms (#525)", () => {
  it("has HC0-HC3 within rounding of the exact variances", () => {
    CASES.forEach((entry, index) => {
      HC_TYPES.forEach((type) => {
        const found = diagonalOf(robustCovariance(entry.columns, entry.residuals, false, type), `${index} ${type}`);
        const tolerance = type === "hc0" || type === "hc1" ? RELATIVE_TOLERANCE.plain : RELATIVE_TOLERANCE.leveraged;
        assertNear(found, entry.diagonals[type], tolerance, `case ${index} ${type}`);
      });
    });
  });

  it("has the clustered and Newey-West variances within rounding of the exact ones", () => {
    CASES.forEach((entry, index) => {
      const clustered = diagonalOf(scoreCovariance(entry.columns, entry.residuals, false, clusterRule(entry)), `${index} cluster`);
      assertNear(clustered, entry.diagonals["cluster"], RELATIVE_TOLERANCE.plain, `case ${index} cluster`);
      const hac = diagonalOf(scoreCovariance(entry.columns, entry.residuals, false, { kind: "hac", maxLags: HAC_LAGS, corrected: true }), `${index} hac`);
      assertNear(hac, entry.diagonals["hac"], RELATIVE_TOLERANCE.plain, `case ${index} hac`);
    });
  });

  it("answers DID's clustered constant error, t and p where the first cell's residuals are tiny", () => {
    const cells = [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ];
    const offsets = [ISSUE_SMALL, 2, 3, 4];
    const rows = [1, -1].flatMap((sign, group) => cells.map(([treated, post], cell) => [1 + sign * (offsets[cell] ?? 0), treated ?? 0, post ?? 0, group + 1]));
    const constant = spilledBeside("=DID(A1:A8,B1:B8,C1:C8,,D1:D8)", rows)[1] ?? [];
    assert.equal(constant[2], ISSUE_CONSTANT_ERROR);
    assert.equal(typeof constant[3], "number");
    assert.equal(typeof constant[4], "number");
  });
});

/** Each standard error WLS answers for a case under a cov_type: the constant's, then each x's. */
function weightedErrors(entry: WeightedCase, covariance: string): CellValue[] {
  const n = entry.ys.length;
  const rows = entry.ys.map((y, row) => [y, ...entry.columns.slice(1).map((column) => column[row] ?? 0), entry.weights[row] ?? 0, entry.groups[row] ?? 0]);
  const formula = `=WLS(A1:A${n},B1:D${n},E1:E${n},TRUE,FALSE,FALSE,${covariance.replace("{n}", String(n))})`;
  return spilledBeside(formula, rows)
    .slice(1, entry.columns.length + 1)
    .map((row) => row[2] ?? "");
}

/** PANELOLS's errors of the case's two regressors under `covariance`, its effects as the case names them. */
function panelErrors(entry: PanelCase, covariance: string): CellValue[] {
  const n = entry.ys.length;
  const rows = entry.ys.map((y, row) => [
    y,
    entry.entities[row] ?? 0,
    entry.entities[row] ?? 0,
    entry.times[row] ?? 0,
    ...entry.columns.map((column) => column[row] ?? 0),
  ]);
  const [entityEffects, timeEffects] = [entry.effects !== "time", entry.effects !== "entity"].map((flag) => (flag ? "TRUE" : "FALSE"));
  const formula = `=PANELOLS(A1:A${n},E1:F${n},B1:B${n},D1:D${n},${entityEffects},${timeEffects},FALSE,${covariance.replace("{n}", String(n))})`;
  return spilledBeside(formula, rows)
    .slice(1, entry.columns.length + 1)
    .map((row) => row[2] ?? "");
}

/** A spreadsheet column's letters, A for 0. */
const columnLetter = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);

/** IV2SLS's errors of the constant, the exogenous regressor if any and the endogenous one under `covariance`. */
function ivErrors(entry: IvCase, covariance: string): CellValue[] {
  const n = entry.ys.length;
  const columns = [...entry.exog, ...entry.endog, ...entry.instruments];
  const rows = entry.ys.map((y, row) => [y, entry.groups[row] ?? 0, ...columns.map((column) => column[row] ?? 0)]);
  const range = (from: number, count: number): string => (count === 0 ? "" : `${columnLetter(from)}1:${columnLetter(from + count - 1)}${n}`);
  const [exog, endog, instruments] = [range(2, entry.exog.length), range(2 + entry.exog.length, 1), range(3 + entry.exog.length, entry.instruments.length)];
  const formula = `=IV2SLS(A1:A${n},${exog},${endog},${instruments},TRUE,FALSE,${covariance.replace("{n}", String(n))})`;
  return spilledBeside(formula, rows)
    .slice(1, entry.exog.length + 3)
    .map((row) => row[2] ?? "");
}

describe("IV2SLS's sandwich beside cancelling terms (#595)", () => {
  it("has every robust and clustered error within rounding of the exact one, both stages exact", () => {
    IV_REFERENCE.forEach((entry, index) => {
      Object.entries(IV_COVARIANCES).forEach(([name, covariance]) => {
        const squares = ivErrors(entry, covariance).map((error) => (typeof error === "number" ? error ** 2 : Number.NaN));
        assertNear(squares, entry.diagonals[name], RELATIVE_TOLERANCE.plain, `IV case ${index} ${name}`);
      });
    });
  });

  it("answers a clustered error of 0 where each cluster's structural moment is 0, though the residuals round", () => {
    const rows = IV_OUTCOMES.map((y, row) => [y, IV_REGRESSORS[row] ?? 0, 1, row < IV_OUTCOMES.length / 2 ? 1 : 2]);
    const [, endogenous] = spilledBeside('=IV2SLS(A1:A10,,B1:B10,C1:C10,FALSE,FALSE,"clustered",D1:D10)', rows);
    assert.deepEqual([endogenous?.[2], endogenous?.[3]], [0, "#NUM!"]);
  });

  it("answers a perfect fit's robust error 0, though the doubles' projections leave it short of 0", () => {
    const rows = IV_PERFECT_X.map((x) => [IV_PERFECT_SLOPE * x, x, x + 1]);
    const [endogenous] = spilledBeside('=IV2SLS(A1:A4,,B1:B4,C1:C4,FALSE,FALSE,"robust")', rows).slice(1);
    assert.deepEqual([endogenous?.[2], endogenous?.[3]], [0, "#NUM!"]);
  });

  it("forms exact inputs in the coefficients' coordinates within the budget, none past it or on collinear instruments", () => {
    const ones = IV_OUTCOMES.map(() => 1);
    const data = { ys: IV_OUTCOMES, exog: [ones], endog: [IV_REGRESSORS], instruments: [IV_REGRESSORS.map((x, row) => x + row)] };
    assert.equal(ivInputs(data, IV_OUTCOMES.length)?.exact.adjugate.length, 2);
    assert.equal(ivInputs(data, PAST_BUDGET_SUMS), null);
    assert.equal(ivInputs({ ...data, instruments: [ones] }, IV_OUTCOMES.length), null);
  });
});

describe("a panel's sandwich with effects beside cancelling terms (#595)", () => {
  it("has every PANELOLS robust and clustered error within rounding of the exact one, for each kind of effect", () => {
    PANEL_REFERENCE.forEach((entry, index) => {
      Object.entries(PANEL_COVARIANCES).forEach(([name, covariance]) => {
        const squares = panelErrors(entry, covariance).map((error) => (typeof error === "number" ? error ** 2 : Number.NaN));
        assertNear(squares, entry.diagonals[name], RELATIVE_TOLERANCE.plain, `panel case ${index} ${entry.effects} ${name}`);
      });
    });
  });

  it("gives a perfect within fit, and a cluster whose residuals are orthogonal to x, errors of 0", () => {
    PANEL_CASES.forEach(({ ys, rule }) => {
      const rows = ys.map((y, row) => [y, PANEL_X[row] ?? 0, PANEL_ENTITIES[row] ?? 0]);
      const [, slope] = spilledBeside(`=PANELOLS(A1:A6,B1:B6,C1:C6,,TRUE,FALSE,FALSE,${rule})`, rows);
      assert.deepEqual([slope?.[2], slope?.[3]], [0, "#NUM!"], `${rule} ${ys.join(",")}`);
    });
  });

  it("forms exact inputs in the regressors' coordinates only where an effect is taken out and within the budget", () => {
    const effects = {
      entities: PANEL_ENTITIES.map((e) => e - 1),
      entityCount: 2,
      times: [0, 1, 2, 0, 1, 2],
      timeCount: 3,
      entityEffects: true,
      timeEffects: true,
    };
    const ys = [0, 0, 3, 1, 1, 7];
    [effects, { ...effects, timeEffects: false }, { ...effects, entityEffects: false }].forEach((kind) => {
      assert.equal(effectsInputs([PANEL_X], ys, kind, ys.length)?.exact.adjugate.length, 1, JSON.stringify(kind));
      assert.equal(effectsInputs([PANEL_X], ys, kind, PAST_BUDGET_SUMS), null, JSON.stringify(kind));
    });
    assert.equal(effectsInputs([PANEL_X], ys, { ...effects, entityEffects: false, timeEffects: false }, ys.length), null);
  });
});

describe("a weighted fit's sandwich beside cancelling terms (#595)", () => {
  it("has every WLS robust, clustered and HAC error within rounding of the exact one", () => {
    WEIGHTED_CASES.forEach((entry, index) => {
      Object.entries(WLS_COVARIANCES).forEach(([name, covariance]) => {
        const squares = weightedErrors(entry, covariance).map((error) => (typeof error === "number" ? error ** 2 : Number.NaN));
        const tolerance = name === "hc2" || name === "hc3" ? RELATIVE_TOLERANCE.leveraged : RELATIVE_TOLERANCE.plain;
        assertNear(squares, entry.diagonals[name], tolerance, `weighted case ${index} ${name}`);
      });
    });
  });

  it("reads the unwhitened data at the whitened fit's units without rounding them there", () => {
    const { a, b, c, d } = SCALED_COLUMNS;
    SCALED_WEIGHTS.forEach((weight) => {
      const rows = [
        [d, a, 0, weight],
        [-d, a, 0, weight],
        [0, b, c, weight],
        [0, b, c, weight],
      ];
      const [, , second] = spilledBeside('=WLS(A1:A4,B1:C4,D1:D4,FALSE,FALSE,FALSE,"hc0")', rows);
      assert.equal(second?.[2], SCALED_ERROR, `weight ${weight}`);
    });
  });

  it("answers a weighted perfect fit's errors 0, its whitened products rounded", () => {
    WLS_RULES.forEach((rule) => {
      const [, constant, slope] = spilledBeside(`=WLS(A1:A4,B1:B4,C1:C4,TRUE,FALSE,FALSE,${rule})`, PERFECT_WLS_ROWS);
      assert.deepEqual([constant?.[2], constant?.[3], slope?.[2], slope?.[3]], [0, "#NUM!", 0, "#NUM!"], rule);
    });
  });
});

/** OLS's errors with no constant for `rule`, the rows padded with rows of 0 (each its own cluster) to `count` rows. */
function paddedErrors(rows: readonly number[][], count: number, rule: string): number[] {
  const width = rows[0]?.length ?? 1;
  const padded = Array.from({ length: count }, (_, i) => [...(rows[i] ?? Array.from({ length: width }, () => 0)), i + 1]);
  const last = String.fromCharCode(CODE_OF_A + width - 1);
  const ruleArgument = rule.replace("GROUPS", `${String.fromCharCode(CODE_OF_A + width)}1:${String.fromCharCode(CODE_OF_A + width)}${count}`);
  return spilledBeside(`=OLS(A1:A${count},B1:${last}${count},FALSE,FALSE,${ruleArgument})`, padded)
    .slice(1, width)
    .map((row) => Number(row[2]));
}

/** Rows (y, x₁, x₂) whose scores span too far to share a shift in every Gram entry, and whose doubles' middle underflows. */
function tinyRows(b: number): number[][] {
  const { a, c, d } = TINY_COLUMNS;
  return [
    [1, a, a],
    [c, 0, b],
    [-c, 0, b],
    [d, 0, b],
    [-d, 0, b],
  ];
}

/** Rows (y, x₁, x₂, x₃) whose scores in LINEST's basis square to 0 before R⁻¹ brings them back. */
function amplifiedRows(): number[][] {
  const [a, b, t, c, d] = AMPLIFIED_POWERS.map((power) => 2 ** power);
  const pairs = [
    [1, a, a, 1],
    [0, 0, b, t],
  ];
  return [...pairs, ...pairs, ...[c, -c, d, -d].map((y) => [y, 0, 0, t])];
}

const assertClose = (actual: readonly number[], expected: readonly number[], label: string): void =>
  expected.forEach((error, j) => {
    assert.ok(error > 0, `${label} ${j}: ${error}`);
    assert.ok(Math.abs((actual[j] ?? 0) - error) <= RELATIVE_TOLERANCE.plain * error, `${label} ${j}: ${actual[j]} vs ${error}`);
  });

/** WLS's HC0 error with unit weights and no constant over `count` rows: x is 1 on the first `ones` rows, where y is
 *  given and sums to 0, so the fit is 0 and the variance Σ(y/ones)², then a row of x 0 and y 1 that adds no score. */
function halfwayError(ys: readonly number[], ones: number, count: number): CellValue {
  const rows = Array.from({ length: count }, (_, i) => [i === ones ? 1 : (ys[i] ?? 0), i < ones ? 1 : 0, 1]);
  return spilledBeside(`=WLS(A1:A${count},B1:B${count},C1:C${count},FALSE,FALSE,FALSE,"hc0")`, rows)[1]?.[2] ?? "";
}

const halfwayPairs = (values: readonly number[]): number[] => values.flatMap((value) => [HALFWAY_UNIT * value, -HALFWAY_UNIT * value]);

/** Scores whose squares Sum2 adds with a carry of 2^-106 beside residuals +2^-53 and −2^-52, so adding those to the
 *  carry one at a time loses the tie's bit: their sum is 0 and their squares' 2 + 2^-106, before 2^-1060. */
function carriedScores(): number[] {
  const start = [1 / 2, 2 ** -27, 2 ** -27, 2 ** -54, -(2 ** -54), 2 ** -54, -(2 ** -54), -(1 + 2 ** -26), 1 / 2];
  const target = 2n ** 52n - 2n ** 28n - 3n;
  const powers = Array.from({ length: CARRY_BITS + 1 }, (_, k) => k).filter((k) => k > 0 && ((target >> BigInt(CARRY_BITS - k)) & 1n) === 1n);
  const pairs = powers.flatMap((k) => {
    const value = 2 ** -(Math.floor(k / 2) + 1);
    return Array.from({ length: k % 2 === 1 ? 1 : 2 }, () => [value, -value]).flat();
  });
  return [...start, ...pairs].map((value) => value * CARRIED_UNIT);
}

describe("a sandwich whose Gram matrix is past the pieces budget, from the exact scores still (#595)", () => {
  it("keeps HC0's errors where the doubles' middle underflows, at any count of rows of 0", () => {
    [TINY_COLUMNS.b, TINY_COLUMNS.b * 2 ** UNDERFLOW_SHIFT].forEach((b) => {
      const rows = tinyRows(b);
      assertClose(paddedErrors(rows, PIECES_ROW_BUDGET, '"hc0"'), paddedErrors(rows, FEW_ROWS, '"hc0"'), `b ${b}`);
    });
  });

  it("rounds a variance at half the smallest double once, above it up and at it to even, either side of the budget", () => {
    [PIECES_ROW_BUDGET, PIECES_ROW_BUDGET + 1].forEach((count) => {
      assert.equal(halfwayError(halfwayPairs([...HALFWAY_VALUES, 2 ** -31]), HALFWAY_ROWS, count), Math.sqrt(Number.MIN_VALUE), `above, ${count} rows`);
      assert.equal(halfwayError(halfwayPairs(HALFWAY_VALUES), HALFWAY_ROWS, count), 0, `at, ${count} rows`);
      assert.equal(halfwayError(carriedScores(), CARRIED_ROWS, count), Math.sqrt(Number.MIN_VALUE), `carried, ${count} rows`);
    });
  });

  it("keeps the variances whose scores in LINEST's basis square to 0, for HC0 and singleton clusters", () => {
    const rows = amplifiedRows();
    const width = rows[0]?.length ?? 1;
    assertClose(paddedErrors(rows, PIECES_ROW_BUDGET, '"hc0"'), paddedErrors(rows, FEW_ROWS, '"hc0"').slice(0, AMPLIFIED_SLOPES), "hc0");
    const cluster = (count: number): number[] => paddedErrors(rows, count, '"cluster",GROUPS').map((error) => error / Math.sqrt(count / (count - width + 1)));
    assertClose(cluster(PIECES_ROW_BUDGET), cluster(FEW_ROWS).slice(0, 1), "cluster");
  });
});

describe("a design past the exact scores' work budget, as main (#525)", () => {
  it("answers groups whose residuals cancel an error of 0 past the budget, as the doubles' arithmetic does", () => {
    const rows = pastBudgetRows();
    const n = rows.length;
    const [, first] = spilledBeside(`=OLS(A1:A${n},B1:AG${n},FALSE,FALSE,"cluster",AH1:AH${n})`, rows);
    assert.deepEqual([first?.[2], first?.[3]], [0, "#NUM!"]);
  });
});

describe("a sandwich covariance where the scores cancel exactly or pass the number range (#525)", () => {
  it("gives a cluster whose scores cancel exactly an error of 0, at any x offset", () => {
    [0, LARGE_OFFSET].forEach((offset) => {
      const rows = [2, -1, 2, 2, -1, 2].map((y, row) => [y, offset + (row % GROUP_SIZE), row < GROUP_SIZE ? 1 : 2]);
      const [, constant, slope] = spilledBeside('=OLS(A1:A6,B1:B6,TRUE,FALSE,"cluster",C1:C6)', rows);
      assert.deepEqual([constant?.[2], slope?.[2], constant?.[3]], [0, 0, "#NUM!"], `offset ${offset}`);
    });
  });

  it("answers #NUM! for a clustered Wald test whose group scores have rank 1", () => {
    const residuals = [1, -2, 1, 1, 0, 2, -1, 0, -2];
    RANK_ONE_STARTS.forEach((first) => {
      const rows = residuals.map((residual, row) => [1 + residual, 1, first + (row % GROUP_SIZE), Math.floor(row / GROUP_SIZE) + 1]);
      const table = spilledBeside('=OLS(A1:A9,B1:C9,FALSE,FALSE,"cluster",D1:D9)', rows);
      assert.equal(table.find((row) => row[0] === "F-statistic")?.[1], "#NUM!", `x from ${first}`);
    });
  });

  it("sums HAC's scores near the largest double without overflowing on the way", () => {
    const design = [
      [1, 1, 1, 1],
      [3, 3, 4, 4],
    ];
    const covariance = scoreCovariance(design, [HALF_LARGE, -HALF_LARGE, 0, 0], true, { kind: "hac", maxLags: HAC_LAGS, corrected: false });
    assert.equal(diagonalOf(covariance, "hac")[0], LARGE_VARIANCE);
  });

  it("gives a cluster whose residuals cancel within each group at a constant x an error of 0", () => {
    const rows = [2, 3, -2, 2, 3, -2].map((y, row) => [y, row < GROUP_SIZE ? 0 : 1, row < GROUP_SIZE ? 1 : 2]);
    const [, constant, slope] = spilledBeside('=OLS(A1:A6,B1:B6,TRUE,FALSE,"cluster",C1:C6)', rows);
    assert.deepEqual([constant?.[2], slope?.[2], constant?.[3], slope?.[3]], [0, 0, "#NUM!", "#NUM!"]);
  });

  it("gives HC a constant that is a mean of identical outcomes an error of 0", () => {
    HC_TYPES.forEach((type) => {
      const rows = [1, 1, 2, 0, 1].map((y, row) => [y, row < 2 ? 0 : 1]);
      const [, constant] = spilledBeside(`=OLS(A1:A5,B1:B5,TRUE,FALSE,"${type}")`, rows);
      assert.deepEqual([constant?.[2], constant?.[3]], [0, "#NUM!"], type);
    });
  });

  it("keeps a cross covariance far smaller than the variances beside it", () => {
    const columns = [
      [1, -1, 0, 0, 1, -1, 1, -1],
      [0, 0, 1, -1, 1, -1, -1, 1],
    ];
    const residuals = [HUGE_RESIDUAL, HUGE_RESIDUAL, HUGE_RESIDUAL, HUGE_RESIDUAL, TINY_RESIDUAL, TINY_RESIDUAL, 0, 0];
    const covariance = scoreCovariance(columns, residuals, false, { kind: "hac", maxLags: 0, corrected: false });
    assert.ok(Array.isArray(covariance) && (covariance[0]?.[1] ?? 0) > 0);
  });
});
