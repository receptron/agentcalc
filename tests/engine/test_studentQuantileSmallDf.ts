// Student's t quantile at a fractional ν, polished by one Newton step on a residual taken as a pair (#152). Checked
// against mpmath (tests/tools/generate_student_quantile_small_df_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cappedStudentCritical,
  cappedStudentUpperQuantile,
  isCappedStudentCriticalPastCap,
  studentCritical,
  studentQuantile,
  studentTwoTailQuantile,
  studentUpperQuantile,
  twoTailShareFromLargest,
  upperShareFromLargest,
} from "../../src/engine/functions/distribution-math.ts";
import { studentReach, twoTailCritical, upperCritical } from "../../src/engine/functions/student-reach-math.ts";
import { BRACKET_CAP } from "../../src/engine/functions/doubling-bracket-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { SMALLEST_NORMAL } from "../../src/engine/decimalText.ts";
import { answerBeside, formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { SUBNORMAL_TARGET_SCALE } from "../../src/engine/functions/subnormal-target-math.ts";
import {
  certainPairRootShare,
  logRateInLogT,
  pairRootShare,
  POLISH_BELOW_DF,
  POLISH_FROM_DF,
  polishedStudentRoot,
  type PairTarget,
  readsPairResidual,
  RELATIVE_RESIDUAL_ERROR,
} from "../../src/engine/functions/student-quantile-polish-math.ts";
import { measureRatioExcess, studentCdfAboveMedian, studentCdfAboveMedianPair } from "../../src/engine/functions/student-cdf-pair-math.ts";

// The step is rounded once more than the root, so an answer is the reference or a neighbour.
const UNITS_ALLOWED = 1;
const ORDINARY_DF = 2.5;
const SMALL_DF = 0.001;
const ROOT_SAMPLE = 0.7;
// #469's adjacent tails at ν = 0.1, both roots past the cap: the search's last point below it came near the first.
const CAP_REACH_PAIR = [6.685954314150127e-32, 6.685954314150128e-32];
const CAP_REACH_DF = 0.1;
// ν across the polished range, each with a tail where the capped search's root crosses the cap.
const CAP_CROSSING_DFS = [0.003, 0.05, 0.37, 0.9];
// A tail whose root is past the cap at every ν above, and one whose root is below it.
const CAP_CROSSING_LOW = Number.MIN_VALUE * 2 ** 60;
const CAP_CROSSING_HIGH = 0.25;
const BISECTION_STEPS = 2200;
// A ν whose rate at a far t is as small as itself: the residual's error over it reaches t's digits.
const TINY_DF = 1e-16;
const FAR_T = 1e300;
// A target far below the measure at FAR_T or TINY_T, past where ddLog overflows in forming its log.
const TINY_TARGET = 1e-305;
const TINY_T = 1e-290;
// A BAYES.NORMAL case from bayes-normal-far-critical-reference.json whose root mpmath puts just below the cap, where
// the rounded tail at the cap reads it as past.
const NEAR_CAP = { level: 0.816398795920913, df: 2 * 0.00118896134692327 };
// Roots whose measure at the largest double, or at the cap, is within the pair residual's own error of the target;
// mpmath puts both below (a gap of about 1e-31 in the mass).
const BELOW_LARGEST = { level: 3.6231897220230873e-10, df: 5.000000002166055e-13 };
const BELOW_CAP = { level: 3.3303378438730643e-10, df: 4.600000000463828e-13 };

interface QuantileRow {
  df: number;
  q: number;
  t: number;
}
const isQuantileRow = (value: unknown): value is QuantileRow =>
  typeof value === "object" && value !== null && ["df", "q", "t"].every((key) => typeof Reflect.get(value, key) === "number");
const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/student-quantile-small-df-reference.json", import.meta.url), "utf8"));
interface BoundaryRow {
  df: number;
  q: number;
  t?: number;
  past?: true;
}
const isBoundaryRow = (value: unknown): value is BoundaryRow =>
  typeof value === "object" &&
  value !== null &&
  ["df", "q"].every((key) => typeof Reflect.get(value, key) === "number") &&
  (typeof Reflect.get(value, "t") === "number" || Reflect.get(value, "past") === true);
/** A fixture group, every row of it of the given shape: a row that is not fails the suite rather than being dropped. */
function groupOf<Row>(key: string, isRow: (value: unknown) => value is Row): Row[] {
  const rows: unknown = typeof fixture === "object" && fixture !== null ? Reflect.get(fixture, key) : undefined;
  if (!Array.isArray(rows) || !rows.every(isRow)) throw new Error(`fixture group ${key} is missing or malformed`);
  return rows;
}
const EXAMPLES = groupOf("examples", isQuantileRow);
const ROWS = [...EXAMPLES, ...groupOf("drawn", isQuantileRow)];
const BOUNDARIES = groupOf("boundaries", isBoundaryRow);
interface CriticalRow {
  df: number;
  level: number;
  t: number;
}
const isCriticalRow = (value: unknown): value is CriticalRow =>
  typeof value === "object" && value !== null && ["df", "level", "t"].every((key) => typeof Reflect.get(value, key) === "number");
const CRITICALS = groupOf("criticals", isCriticalRow);
interface ResidualRow {
  df: number;
  t: number;
  target: number;
  falling: boolean;
  excess: number;
}
const isResidualRow = (value: unknown): value is ResidualRow =>
  typeof value === "object" &&
  value !== null &&
  ["df", "t", "target", "excess"].every((key) => typeof Reflect.get(value, key) === "number") &&
  typeof Reflect.get(value, "falling") === "boolean";
const COMPLEMENTED = groupOf("complemented", isResidualRow);
const UNCERTAIN = groupOf("uncertain", isResidualRow);
interface CapSideRow {
  level: number;
  df: number;
  past: boolean;
}
const isCapSideRow = (value: unknown): value is CapSideRow =>
  typeof value === "object" &&
  value !== null &&
  ["level", "df"].every((key) => typeof Reflect.get(value, key) === "number") &&
  typeof Reflect.get(value, "past") === "boolean";
const CAP_SIDES = groupOf("capSides", isCapSideRow);
interface HalfRow {
  p: number;
  df: number;
  t: number;
}
const isHalfRow = (value: unknown): value is HalfRow =>
  typeof value === "object" && value !== null && ["p", "df", "t"].every((key) => typeof Reflect.get(value, key) === "number");
const HALVES = groupOf("halves", isHalfRow);
interface ScaledTargetRow {
  kind: "upper" | "twoTail";
  p: number;
  df: number;
  t?: number;
  past?: true;
}
const isScaledTargetRow = (value: unknown): value is ScaledTargetRow =>
  typeof value === "object" &&
  value !== null &&
  ["upper", "twoTail"].includes(String(Reflect.get(value, "kind"))) &&
  ["p", "df"].every((key) => typeof Reflect.get(value, key) === "number") &&
  (typeof Reflect.get(value, "t") === "number" || Reflect.get(value, "past") === true);
const SCALED_TARGETS = groupOf("scaledTargets", isScaledTargetRow);
const CLOSED_FORM_CRITICALS = groupOf("closedFormCriticals", isCriticalRow);
const PAST_BRACKET_TAILS = groupOf("pastBracketTails", isBoundaryRow);
const LINEAR_CRITICALS = groupOf("linearCriticals", isCriticalRow);
const POSTERIOR_LINEAR_CRITICALS = groupOf("posteriorLinearCriticals", isCriticalRow);
interface ScaledReachRow {
  df: number;
  p: number;
  scale: number;
  value: number;
}
const isScaledReachRow = (value: unknown): value is ScaledReachRow =>
  typeof value === "object" && value !== null && ["df", "p", "scale", "value"].every((key) => typeof Reflect.get(value, key) === "number");
const SCALED_REACHES = groupOf("scaledReaches", isScaledReachRow);
// Below POLISH_FROM_DF the search's root is not polished: it is close to mpmath's, not within a unit of it.
const UNPOLISHED_RELATIVE_ERROR = 1e-12;
const unscaled = (scaled: number): PairTarget => ({ scaled, scale: 1 });
// At ν FAR_RATIO_DF the tail at the largest t is far above FAR_SCALED_TARGET: their log ratio passes e^690.
const FAR_RATIO_DF = 0.02;
const FAR_SCALED_TARGET = 1e-308;
// ν where the root is polished, and integer ν where the one tail's searches either side of the smallest normal q are
// not ordered but T.INV.2T's are.
const POLISHED_ORDER_DFS = [0.99648, 0.998, 0.9999];
const UNPOLISHED_ORDER_DFS = [11, 20, 270];
// ν and scales at which reaches are walked across the polish step's limit, 2^-30 of the largest double.
const REACH_DF = 0.9965;
const REACH_SCALES = [0.5, 0.75, 0.99, 0.99999999999999];
const NEAR_LIMIT_SHARE = 2 ** -30;
const SHARE_BISECTIONS = 200;
// Probabilities that bracket a root just past the largest double at REACH_DF.
const REACH_BRACKET = { low: 1e-320, high: 1e-300 };

/** The probability where the polish step from the largest double toward the root is `target`; it falls as p rises. */
function probabilityAtShare(df: number, share: (p: number, df: number) => number | undefined, target: number): number {
  const bracket = { ...REACH_BRACKET };
  Array.from({ length: SHARE_BISECTIONS }).forEach(() => {
    const middle = (bracket.low + bracket.high) / 2;
    if ((share(middle, df) ?? Number.NEGATIVE_INFINITY) > target) bracket.low = middle;
    else bracket.high = middle;
  });
  return bracket.high;
}
// Adjacent inputs walked on each side of a route change.
const STEPS_EACH_SIDE = 64;
/** The doubles from `steps` below `center` to `steps` above it, in order. */
function doublesAround(center: number, steps: number): number[] {
  const below = Array.from({ length: steps }).reduce<number[]>((found) => [nextAfter(found[0], 0), ...found], [center]);
  return Array.from({ length: steps }).reduce<number[]>((found) => [...found, nextAfter(found[found.length - 1], 1)], below);
}
const isOrdered = (values: number[], rising: boolean): boolean =>
  values.every((value, index) => index === 0 || (rising ? value >= values[index - 1] : value <= values[index - 1]));
/** Whether `answer` keeps its order over the doubles around `center`. */
const isOrderedAround = (center: number, answer: (at: number) => number, rising: boolean): boolean =>
  isOrdered(doublesAround(center, STEPS_EACH_SIDE).map(answer), rising);
// Boundary rows that are a q and the next double at the same ν.
const ADJACENT_PAIRS = 2;
// #152's examples and its claim comment's: every one is kept, its root below the generator's cap.
const EXAMPLE_COUNT = 7;

/** The largest tail whose capped root is the cap at ν, bisected between tails on either side of it. */
function capCrossing(df: number): number {
  const isAtCap = (q: number): boolean => cappedStudentUpperQuantile(q, df) === BRACKET_CAP;
  const bracket = { past: CAP_CROSSING_LOW, below: CAP_CROSSING_HIGH };
  Array.from({ length: BISECTION_STEPS }).forEach(() => {
    const geometric = Math.sqrt(bracket.past) * Math.sqrt(bracket.below);
    const middle = geometric > bracket.past && geometric < bracket.below && bracket.below > 2 * bracket.past ? geometric : (bracket.past + bracket.below) / 2;
    if (middle <= bracket.past || middle >= bracket.below) return;
    if (isAtCap(middle)) bracket.past = middle;
    else bracket.below = middle;
  });
  return bracket.past;
}

/** How many doubles apart a and b are, both positive and finite. */
function unitsApart(a: number, b: number): number {
  assert.ok(
    [a, b].every((x) => x > 0 && Number.isFinite(x)),
    `${a} and ${b} are not both positive and finite`,
  );
  const [low, high] = a < b ? [a, b] : [b, a];
  const state = { at: low, count: 0 };
  while (state.at < high && state.count <= UNITS_ALLOWED) {
    state.at = nextAfter(state.at, Number.POSITIVE_INFINITY);
    state.count += 1;
  }
  return state.count;
}

describe("the side of a cap at a fractional ν (#152)", () => {
  it("falls back to the measure's own test at a cap where the residual cannot tell the side", () => {
    assert.ok(Number.isFinite(studentCritical(BELOW_LARGEST.level, BELOW_LARGEST.df)));
    assert.equal(isCappedStudentCriticalPastCap(BELOW_CAP.level, BELOW_CAP.df), false);
  });

  it("reads the side of the cap from the central mass's own test where the residual cannot tell it", () => {
    assert.deepEqual(
      CAP_SIDES.map(({ past }) => past),
      [true, false],
    );
    CAP_SIDES.forEach(({ level, df, past }) => assert.equal(isCappedStudentCriticalPastCap(level, df), past, `level ${level}, ν ${df}`));
  });
});

describe("Student's t quantile at a fractional ν (#152)", () => {
  it("is mpmath's root, or a neighbour of it, at #152's examples and generated ν and q", () => {
    assert.equal(EXAMPLES.length, EXAMPLE_COUNT);
    ROWS.forEach(({ df, q, t }) => {
      assert.ok(unitsApart(studentUpperQuantile(q, df), t) <= UNITS_ALLOWED, `ν ${df}, q ${q}: ${studentUpperQuantile(q, df)} against ${t}`);
      assert.ok(unitsApart(-studentQuantile(q, df), t) <= UNITS_ALLOWED, `ν ${df}, p ${q}`);
    });
  });

  it("moves past the doubling the rounded tail stops at, and reads the largest double's side from the pair", () => {
    assert.ok(BOUNDARIES.some((row) => row.past) && BOUNDARIES.some((row) => !row.past));
    BOUNDARIES.forEach(({ df, q, t }) => {
      const found = studentUpperQuantile(q, df);
      if (t === undefined) assert.ok(Number.isNaN(found), `ν ${df}, q ${q}: ${found} where the root is past the largest double`);
      else assert.ok(unitsApart(found, t) <= UNITS_ALLOWED, `ν ${df}, q ${q}: ${found} against ${t}`);
      assert.ok(cappedStudentUpperQuantile(q, df) <= BRACKET_CAP);
    });
  });

  it("does not rise from one q to the next double at the same ν", () => {
    const adjacent = BOUNDARIES.slice(1).filter((row, index) => row.df === BOUNDARIES[index].df);
    assert.equal(adjacent.length, ADJACENT_PAIRS);
    adjacent.forEach((row) => {
      const before = BOUNDARIES[BOUNDARIES.indexOf(row) - 1];
      assert.ok(studentUpperQuantile(row.q, row.df) <= studentUpperQuantile(before.q, before.df), `ν ${row.df}, q ${before.q} then ${row.q}`);
    });
  });

  it("does not fall from one level to the next double, in either rule, each within a unit of mpmath's root", () => {
    [studentCritical, cappedStudentCritical].forEach((critical) => {
      const found = CRITICALS.map(({ df, level }) => critical(level, df));
      assert.ok(found[0] <= found[1], `${found[0]} then ${found[1]}`);
      CRITICALS.forEach(({ t }, index) => assert.ok(unitsApart(found[index], t) <= UNITS_ALLOWED, `${found[index]} against ${t}`));
    });
  });

  it("keeps the search's root from a ν of 1 up", () => {
    [POLISH_BELOW_DF, ORDINARY_DF].forEach((df) => assert.equal(polishedStudentRoot(ROOT_SAMPLE, df, unscaled(0.3), true), ROOT_SAMPLE));
  });

  it("keeps a capped search at its cap where the root is past it", () => {
    const [q, df] = [1e-300, SMALL_DF];
    assert.equal(cappedStudentUpperQuantile(q, df), BRACKET_CAP);
  });

  it("leaves 0, an infinite or a NaN root as it is", () => {
    [0, Number.POSITIVE_INFINITY, Number.NaN].forEach((t) => assert.ok(Object.is(polishedStudentRoot(t, SMALL_DF, unscaled(0.3), true), t)));
  });

  it("keeps the search's root where ν is so small that the residual cannot place the root within half a unit", () => {
    assert.equal(pairRootShare(FAR_T, TINY_DF, unscaled(0.3), true), undefined);
    assert.equal(polishedStudentRoot(FAR_T, TINY_DF, unscaled(0.3), true), FAR_T);
    assert.equal(typeof pairRootShare(FAR_T, SMALL_DF, unscaled(0.3), true), "number");
  });

  it("reads the side of the cap as the polished root does, below it where mpmath has the root", () => {
    assert.ok(studentCritical(NEAR_CAP.level, NEAR_CAP.df) < BRACKET_CAP);
    assert.equal(isCappedStudentCriticalPastCap(NEAR_CAP.level, NEAR_CAP.df), false);
    assert.equal(isCappedStudentCriticalPastCap(0.95, 0.004), true);
  });
});

describe("the polishing step's parts", () => {
  it("reads the measure's ratio to its target from the series summed, without underflow", () => {
    const tail = 1 - studentCdfAboveMedian(ROOT_SAMPLE, ORDINARY_DF);
    const excessAt = (t: number, df: number, target: number, falling: boolean): number => measureRatioExcess(t, df, target, falling).excess;
    assert.ok(Math.abs(excessAt(ROOT_SAMPLE, ORDINARY_DF, tail, true)) < 1e-15);
    assert.ok(Math.abs(excessAt(ROOT_SAMPLE, ORDINARY_DF, 0.5 - tail, false)) < 1e-15);
    assert.ok(excessAt(ROOT_SAMPLE, ORDINARY_DF, tail / 2, true) > 0.9);
    [excessAt(FAR_T, SMALL_DF, TINY_TARGET, true), excessAt(TINY_T, SMALL_DF, TINY_TARGET, false)].forEach((excess) => assert.ok(excess > 0, `${excess}`));
  });

  it("bounds the residual's error by ½/target where the measure is ½ less the other series, as mpmath measures it", () => {
    COMPLEMENTED.forEach(({ df, t, target, falling, excess }) => {
      const found = measureRatioExcess(t, df, target, falling);
      assert.equal(found.errorScale, 0.5 / target, `ν ${df}, t ${t}: not the complemented series`);
      assert.ok(Math.abs(found.excess - excess) <= RELATIVE_RESIDUAL_ERROR * found.errorScale, `ν ${df}, t ${t}: ${found.excess} against ${excess}`);
    });
    // The first row is a mass whose error passes the bound relative to the measure alone.
    const [first] = COMPLEMENTED;
    assert.ok(Math.abs(measureRatioExcess(first.t, first.df, first.target, first.falling).excess - first.excess) > RELATIVE_RESIDUAL_ERROR);
  });

  it("does not take the sign of a residual inside its error bound, at a ν it polishes", () => {
    assert.ok(UNCERTAIN.length > 0);
    UNCERTAIN.forEach(({ df, t, target, falling }) => {
      assert.equal(typeof pairRootShare(t, df, unscaled(target), falling), "number");
      assert.equal(certainPairRootShare(t, df, unscaled(target), falling), undefined, `ν ${df}, t ${t}`);
    });
  });

  it("takes the sign alone of a scaled residual whose ratio would overflow the pair arithmetic", () => {
    const target: PairTarget = { scaled: FAR_SCALED_TARGET * SUBNORMAL_TARGET_SCALE, scale: SUBNORMAL_TARGET_SCALE };
    assert.ok(measureRatioExcess(Number.MAX_VALUE, FAR_RATIO_DF, target.scaled, true, target.scale).excess > 0);
    assert.ok((certainPairRootShare(Number.MAX_VALUE, FAR_RATIO_DF, target, true) ?? 0) > 0);
  });

  it("polishes two adjacent two-sided p whose halves round to the same double, each to its own root", () => {
    const [rounded, exact] = HALVES;
    assert.equal(rounded.p / 2, exact.p / 2);
    HALVES.forEach(({ p, df, t }) => assert.ok(unitsApart(studentTwoTailQuantile(p, df), t) <= UNITS_ALLOWED, `p ${p}`));
    assert.notEqual(studentTwoTailQuantile(rounded.p, rounded.df), studentTwoTailQuantile(exact.p, exact.df));
  });

  it("reads the pair residual for a target that is a normal double at its power-of-two scale", () => {
    [SMALLEST_NORMAL, ROOT_SAMPLE].forEach((target) => assert.ok(readsPairResidual(target, 1), `${target}`));
    [nextAfter(SMALLEST_NORMAL, 0), Number.MIN_VALUE].forEach((target) => assert.ok(!readsPairResidual(target, 1), `${target}`));
    [ROOT_SAMPLE, SMALLEST_NORMAL].forEach((target) => assert.ok(readsPairResidual(target, SUBNORMAL_TARGET_SCALE), `${target}`));
  });

  it("polishes from POLISH_FROM_DF up whatever the q, and not below it", () => {
    assert.equal(typeof pairRootShare(FAR_T, POLISH_FROM_DF, unscaled(0.3), true), "number");
    assert.equal(pairRootShare(ROOT_SAMPLE, POLISH_FROM_DF / 2, unscaled(0.3), true), undefined);
  });

  it("has no share from a ν of 1 up, or at 0, an infinite or a NaN t", () => {
    [POLISH_BELOW_DF, ORDINARY_DF].forEach((df) => assert.equal(pairRootShare(ROOT_SAMPLE, df, unscaled(0.3), true), undefined));
    [0, Number.POSITIVE_INFINITY, Number.NaN].forEach((t) => assert.equal(pairRootShare(t, SMALL_DF, unscaled(0.3), true), undefined));
  });

  it("gives ln(t·f(t)) where t² overflows, and agrees with the pair's slope at an ordinary t", () => {
    assert.ok(Number.isFinite(logRateInLogT(1e300, SMALL_DF)));
    const [t, df, h] = [3, ORDINARY_DF, 1e-6];
    const slope = (studentCdfAboveMedianPair(t * (1 + h), df).hi - studentCdfAboveMedianPair(t * (1 - h), df).hi) / (2 * h);
    assert.ok(Math.abs(slope / Math.exp(logRateInLogT(t, df)) - 1) < 1e-6);
  });
});

describe("Student's t quantile at a fractional ν, a target read at its scale and a closed-form critical value (#469, #470)", () => {
  it("answers a subnormal target as mpmath does, past the largest double included", () => {
    assert.equal(SCALED_TARGETS.length, 9);
    SCALED_TARGETS.forEach(({ kind, p, df, t }) => {
      const found = kind === "upper" ? studentUpperQuantile(p, df) : studentTwoTailQuantile(p, df);
      assert.ok(Object.is(found, t ?? Number.NaN), `${kind} ${p} at ν ${df}: ${found}`);
    });
  });

  it("answers a critical value its closed form finds as mpmath does, on both sides of where that form takes over", () => {
    CLOSED_FORM_CRITICALS.forEach(({ df, level, t }) => {
      [studentCritical, cappedStudentCritical].forEach((critical) => assert.equal(critical(level, df), t, `${level} at ν ${df}`));
    });
  });

  it("keeps adjacent tails in order across the smallest normal double: one-tailed where polished, two-tailed at any ν", () => {
    POLISHED_ORDER_DFS.forEach((df) =>
      assert.ok(
        isOrderedAround(SMALLEST_NORMAL, (p) => studentUpperQuantile(p, df), false),
        `upper at ν ${df}`,
      ),
    );
    [...POLISHED_ORDER_DFS, ...UNPOLISHED_ORDER_DFS].forEach((df) =>
      assert.ok(
        isOrderedAround(2 * SMALLEST_NORMAL, (p) => studentTwoTailQuantile(p, df), false),
        `two tails at ν ${df}`,
      ),
    );
  });

  it("answers a level whose half rounds by its exact mass where that mass is linear in t", () => {
    assert.ok(LINEAR_CRITICALS.length > 0);
    LINEAR_CRITICALS.forEach(({ df, level, t }) => {
      [studentCritical, cappedStudentCritical].forEach((critical) => assert.ok(unitsApart(critical(level, df), t) <= UNITS_ALLOWED, `ν ${df}`));
    });
  });

  it("keeps adjacent levels' critical values in order where the closed form takes over", () => {
    CLOSED_FORM_CRITICALS.forEach(({ df, level }) => {
      assert.ok(
        isOrderedAround(level, (at) => studentCritical(at, df), true),
        `${level} at ν ${df}`,
      );
    });
  });

  it("reads a normal target's residual within its own error bound whether or not the target is scaled", () => {
    COMPLEMENTED.forEach(({ df, t, target, falling }) => {
      const scaled = { scaled: target * SUBNORMAL_TARGET_SCALE, scale: SUBNORMAL_TARGET_SCALE };
      const plain = measureRatioExcess(t, df, target, falling);
      const found = measureRatioExcess(t, df, scaled.scaled, falling, scaled.scale);
      assert.equal(found.errorScale, plain.errorScale);
      assert.ok(Math.abs(found.excess - plain.excess) <= RELATIVE_RESIDUAL_ERROR * plain.errorScale, `ν ${df}, t ${t}`);
    });
  });

  it("answers a root past 2^1023 that is a double as that root, and one past the largest double as NaN (#151)", () => {
    assert.equal(PAST_BRACKET_TAILS.length, 2);
    PAST_BRACKET_TAILS.forEach(({ df, q, t }) => {
      const found = studentQuantile(q, df);
      if (t === undefined) return assert.ok(Number.isNaN(studentUpperQuantile(q, df)), `${q} at ν ${df}: ${found}`);
      assert.ok(-found > BRACKET_CAP && Math.abs(-found / t - 1) <= UNPOLISHED_RELATIVE_ERROR, `${q} at ν ${df}: ${found}`);
    });
  });
});

describe("a capped Student's t quantile whose root is past its cap (#469)", () => {
  it("answers the cap for every root past it, so adjacent tails stay in order where the capped root crosses it", () => {
    CAP_REACH_PAIR.forEach((q) => assert.equal(cappedStudentUpperQuantile(q, CAP_REACH_DF), BRACKET_CAP, `q ${q}`));
    assert.ok(cappedStudentCritical(NEAR_CAP.level, NEAR_CAP.df) < BRACKET_CAP);
    CAP_CROSSING_DFS.forEach((df) => {
      const crossing = capCrossing(df);
      assert.equal(cappedStudentUpperQuantile(crossing, df), BRACKET_CAP, `ν ${df}`);
      assert.ok(cappedStudentUpperQuantile(nextAfter(crossing, 1), df) < BRACKET_CAP, `ν ${df}`);
      assert.ok(
        isOrderedAround(crossing, (q) => cappedStudentUpperQuantile(q, df), false),
        `ν ${df}, q ${crossing}`,
      );
    });
  });
});

describe("DIST's t quantile where the root is past the largest double (#470)", () => {
  it("answers DIST's t quantile past the largest double as #NUM! at scale 1, and finite where the scale brings it back", () => {
    assert.equal(formulaValue('=DIST("t",7.319422587321E-309,{0.998,0,1},"ppf")'), "#NUM!");
    assert.ok(Number.isFinite(formulaValue('=DIST("t",7.319422587321E-309,{0.998,0,0.5},"ppf")')));
  });

  it("answers a scaled quantile whose root is just past the largest double to mpmath's, in order", () => {
    assert.equal(SCALED_REACHES.length, 5);
    const found = SCALED_REACHES.map(({ df, p, scale }) => answerBeside([p], `=DIST("t",A1,{${df},0,${scale}},"ppf")`));
    found.forEach((value, at) => assert.equal(value, SCALED_REACHES[at]?.value, `row ${at}`));
    [1, 3].forEach((at) => assert.ok(Number(found[at]) < Number(found[at + 1]), `rows ${at} and ${at + 1}`));
  });

  it("keeps scaled reaches in order across the polish step's limit, for one and two tails", () => {
    const constructors = [
      { critical: upperCritical, share: upperShareFromLargest },
      { critical: twoTailCritical, share: twoTailShareFromLargest },
    ];
    constructors.forEach(({ critical, share }) =>
      REACH_SCALES.forEach((scale) => {
        const limit = probabilityAtShare(REACH_DF, share, NEAR_LIMIT_SHARE);
        assert.ok(
          isOrderedAround(limit, (p) => studentReach(critical(p, REACH_DF), scale), false),
          `scale ${scale}`,
        );
      }),
    );
  });

  it("orders BAYES.NORMAL's ends either side of where its linear critical value turns subnormal", () => {
    const ends = POSTERIOR_LINEAR_CRITICALS.map(({ level, t }) => {
      const upper = spilledBeside("=BAYES.NORMAL(B1:B2,0,1,0.049,0.049,A1)", [
        [level, ""],
        ["", ""],
      ])[0]?.[5];
      assert.ok(unitsApart(Number(upper), t) <= UNITS_ALLOWED, `level ${level}: ${upper}`);
      return Number(upper);
    });
    assert.ok((ends[0] ?? 0) < (ends[1] ?? 0));
  });

  it("keeps the logarithmic reach above the polished range, where the search's verdict at its cap is from a rounded tail", () => {
    assert.ok(Number.isFinite(formulaValue('=DIST("t",4.283447909576E-310,{1.002,0,1},"ppf")')));
  });
});
