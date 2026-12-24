/**
 * The t and normal distributions and the t-test, as pure numerics. Tails are computed
 * directly rather than as 1 − (the rest), so a small p-value keeps its relative precision.
 * The spreadsheet rules (argument checks, #NUM!) live in distributions.ts.
 */

import { SMALLEST_NORMAL } from "../decimalText";
import { centralNormalQuantile, isCentralProbability } from "./central-normal-quantile-math";
import { normalQuantileOfLogOn } from "./log-normal-tail-math";
import { nearerDouble } from "./nearer-double-math";
import { normalCdfExcess, SERIES_REACH } from "./normal-cdf-excess-math";
import { normalCdfSeries } from "./normal-cdf-series-math";
import { nextAfter, twoSum } from "./double-double-math";
import { logsOfRatioShare } from "./ratio-share-math";
import { logBeta, regularizedBetaFromLogs, regularizedGammaUpper } from "./special-functions";
import { sampleMean } from "./sampleMean";
import { scaledOnce } from "./scaled-once-math";
import { linearCritical, subnormalLinearCritical, tinyFreedomCritical } from "./small-level-critical-math";
import type { ScaledNumber } from "./scaledNumber";
import { LARGE_DF, studentCentralMass, studentCentralMassReaches } from "./student-central-mass-math";
import { studentCdfAboveMedian } from "./student-cdf-pair-math";
import { certainPairRootShare, isPolishedDf, pairRootShare, polishedStudentRoot, readsPairResidual, type PairTarget } from "./student-quantile-polish-math";
import { isCentralMassRoute } from "./student-lower-tail-route-math";
import { SUBNORMAL_TARGET_SCALE, targetScale } from "./subnormal-target-math";
import { BRACKET_CAP, CAPPED_BELOW_LARGEST, TO_LARGEST_DOUBLE, type BracketRule } from "./doubling-bracket-math";

const SQRT_2PI = Math.sqrt(2 * Math.PI);

/** −x without producing −0, which a cell would show as "-0" at the median. */
const negate = (x: number): number => (x === 0 ? 0 : -x);
const RELATIVE_STEP = 1e-15;
const MAX_ITERATIONS = 200;

// ---------------------------------------------------------------- normal

export const normalDensity = (z: number): number => Math.exp(-0.5 * z * z) / SQRT_2PI;

/** P(Z > z) for the standard normal, times `scale` (a power of 2) where an inverse asks for it. erfc(x) is
 *  Q(1/2, x²), so the upper tail is half of it. */
export function normalUpperTail(z: number, scale = 1): number {
  const half = halvedGammaTail(z, scale);
  return z >= 0 ? half : scale - half;
}

/** ½ · Q(½, z²/2) · scale; where that is subnormal and the scale is 2 or more, the ½ goes into the gamma's own scale
 *  instead, so it is not halved after rounding. A normal answer is main's. */
function halvedGammaTail(z: number, scale: number): number {
  const half = 0.5 * regularizedGammaUpper(0.5, 0.5 * z * z, scale);
  return half < SMALLEST_NORMAL && scale >= 2 ? regularizedGammaUpper(0.5, 0.5 * z * z, scale / 2) : half;
}

/** P(Z ≤ z) as main computed it for every z, through the incomplete gamma: tens of units off at ordinary z. */
export const gammaNormalCdf = (z: number): number => normalUpperTail(-z);

/** P(Z ≤ z): within the reach the nearest double, but within 2^-52·K(z) of a unit of halfway either neighbour (normal-cdf-series-math). */
export const normalCdf = (z: number): number => (Math.abs(z) <= SERIES_REACH ? normalCdfSeries(z) : gammaNormalCdf(z));

// Acklam's rational approximation of the normal quantile, refined below by Halley steps.
const ACKLAM_A = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
const ACKLAM_B = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
const ACKLAM_C = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
const ACKLAM_D = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
const ACKLAM_LOW = 0.02425;
// From here up Φ − p in double-double keeps the digits a step on the rounded normalCdf loses to cancellation.
const SERIES_FROM = 1e-5;

const polynomial = (coefficients: number[], x: number): number => coefficients.reduce((sum, coefficient) => sum * x + coefficient, 0);

/** Acklam's starting point for the z with P(Z ≤ z) = p, for 0 < p ≤ 1/2. */
export function acklamLowerQuantile(p: number): number {
  if (p < ACKLAM_LOW) {
    const q = Math.sqrt(-2 * Math.log(p));
    return polynomial(ACKLAM_C, q) / (polynomial(ACKLAM_D, q) * q + 1);
  }
  const q = p - 0.5;
  const r = q * q;
  return (polynomial(ACKLAM_A, r) * q) / (polynomial(ACKLAM_B, r) * r + 1);
}

/** One Halley step towards the z with P(Z ≤ z) = p, given `excess`, the start's Φ(z) − p. */
export function halleyStep(z: number, excess: number): number {
  const u = excess / normalDensity(z);
  return z - u / (1 + (z * u) / 2);
}

// The Halley step's own error is far below this share of a unit, so only a sum this near halfway is checked again.
const HALFWAY_SCREEN = 2 ** -20;

/** Whether `rounded`, a sum rounded with `error` left over, is within HALFWAY_SCREEN of a unit of halfway. */
function isNearHalfway(rounded: number, error: number): boolean {
  if (error === 0) return false;
  const gap = Math.abs(nextAfter(rounded, error) - rounded);
  return Math.abs(Math.abs(error) - gap / 2) < HALFWAY_SCREEN * gap;
}

/** z or its neighbour towards the root, whichever is nearer: the root lies −(Φ(z) − p)/φ(z) from z. */
const nearerToRoot = (z: number, p: number): number => nearerDouble(z, -normalCdfExcess(z, p) / normalDensity(z));

/** The z with P(Z ≤ z) = p from a start within Halley's reach, rounded to the nearer double where the step is near halfway. */
function seriesQuantile(start: number, p: number): number {
  const u = normalCdfExcess(start, p) / normalDensity(start);
  const [rounded, error] = twoSum(start, -u / (1 + (start * u) / 2));
  return isNearHalfway(rounded, error) ? nearerToRoot(rounded, p) : rounded;
}

/** The z with P(Z ≤ z) = p, for 0 < p < 1, refined below SERIES_FROM by steps on `cdf`. */
export function normalQuantileOn(p: number, cdf: (z: number) => number): number {
  // 1 − p is exact for p ≥ 1/2, so the upper half is the mirror of the lower one.
  if (p > 0.5) return negate(normalQuantileOn(1 - p, cdf));
  if (p >= SERIES_FROM) {
    return seriesQuantile(isCentralProbability(p) ? centralNormalQuantile(p) : acklamLowerQuantile(p), p);
  }
  // A deep subnormal Φ keeps too few bits for Halley steps on Φ to refine the start; log Φ keeps its digits.
  if (p > 0 && p < SMALLEST_NORMAL) return normalQuantileOfLogOn(Math.log(p), cdf);
  const state = { z: acklamLowerQuantile(p) };
  for (let step = 0; step < 3; step += 1) state.z = halleyStep(state.z, cdf(state.z) - p);
  return state.z;
}

/** The z with P(Z ≤ z) = p, for 0 < p < 1. */
export const normalQuantile = (p: number): number => normalQuantileOn(p, normalCdf);

/** The z with P(Z > z) = q, for 0 < q < 1. */
export const normalUpperQuantile = (q: number): number => negate(normalQuantile(q));

// ---------------------------------------------------------------- Student's t

/** The t density with `df` degrees of freedom: 1 / (√ν B(ν/2, 1/2)) · (1 + t²/ν)^(−(ν+1)/2). */
/** ln of Student's t density, finite where the density itself underflows to 0. */
export function studentLogDensity(t: number, df: number): number {
  return -logBeta(df / 2, 0.5) - 0.5 * Math.log(df) - ((df + 1) / 2) * Math.log1p((t * t) / df);
}

export function studentDensity(t: number, df: number): number {
  return Math.exp(studentLogDensity(t, df));
}

/** P(T > t), times `scale` (a power of 2) where an inverse asks for it. For t ≥ 0 it is ½ · I_x(ν/2, ½) with
 *  x = ν / (ν + t²) = r / (1 + r), r = ν / t². It goes through ln r, so t² never overflows and 1 − x keeps its digits
 *  for a small t. */
export function studentUpperTail(t: number, df: number, scale = 1): number {
  if (t < 0 && t > Number.NEGATIVE_INFINITY && !(df >= LARGE_DF) && !isCentralMassRoute(df)) return scale * studentCdfAboveMedian(-t, df);
  return studentUpperTailFromBeta(t, df, scale);
}

/** `studentUpperTail` with 1 − tail for a t < 0 in place of the paired series: some units of the last place off, at a
 *  small fraction of the cost, for an integrand evaluated at every node. */
function studentUpperTailFromBeta(t: number, df: number, scale = 1): number {
  if (t === 0) return HALF_TAIL * scale;
  if (df >= LARGE_DF) return largeDfUpperTail(t, df, scale);
  if (t < 0 && isCentralMassRoute(df)) return scale * (HALF_TAIL + studentCentralMass(-t, df));
  const half = studentTailBeta(t, df, HALF_TAIL * scale);
  return t >= 0 ? half : scale - half;
}

const HALF_TAIL = 0.5;

/** scale · I_x(ν/2, ½), x = ν / (ν + t²): P(|T| > |t|) at a scale of 1, one tail at ½, the scale applied before a
 *  subnormal tail is rounded. */
function studentTailBeta(t: number, df: number, scale: number): number {
  const { logX, logComplement } = logsOfRatioShare(Math.log(df) - 2 * Math.log(Math.abs(t)));
  return regularizedBetaFromLogs(logX, logComplement, df / 2, HALF_TAIL, scale);
}

/** P(|T| > t) for t ≥ 0, taken whole rather than as twice the one tail, which would round a subnormal tail twice.
 *  From LARGE_DF up it is still twice the normal-approximation tail, so a subnormal answer there is rounded twice. */
export function studentTwoTail(t: number, df: number): number {
  if (t === 0) return 1;
  if (df >= LARGE_DF) return 2 * largeDfUpperTail(t, df);
  return studentTailBeta(t, df, 1);
}

/** A two-sided p, 2·P(T > t) for t ≥ 0, as the callers had it wherever it is normal; below the normals the tail is
 *  asked for doubled, so it is rounded once. */
export const doubledStudentTail = (t: number, df: number): number => scaledOnce(TWO_SIDES, (scale) => studentUpperTail(t, df, scale));
const TWO_SIDES = 2;

/** P(T > t) for a large ν by Abramowitz & Stegun 26.7.8: the normal tail at
 *  t(1 − 1/4ν) / √(1 + t²/2ν). Its error falls with 1/ν², where the incomplete beta's continued
 *  fraction loses digits as ν grows (and overflows to NaN near the largest number). The root is
 *  taken as hypot(1, t·√(1/2ν)), so t² is never formed and a t near the largest number does not overflow. */
function largeDfUpperTail(t: number, df: number, scale = 1): number {
  const quarterInverse = 1 / (4 * df);
  return normalUpperTail((t * (1 - quarterInverse)) / Math.hypot(1, t * Math.sqrt(2 * quarterInverse)), scale);
}

/** P(T ≤ t). */
export const studentCdf = (t: number, df: number): number => studentUpperTail(-t, df);

/** P(T ≤ t) as `studentUpperTailFromBeta` gives it, for an integrand. */
export const studentCdfFromBeta = (t: number, df: number): number => studentUpperTailFromBeta(-t, df);

/** The equation a quantile solves: measure(t) = target, where the measure falls (the upper tail) or rises (the
 *  mass between 0 and t) as t grows. Both sides are `scale` times the probability they stand for; `rule` brackets t. */
interface QuantileEquation {
  measure: (t: number, df: number) => number;
  target: number;
  falling: boolean;
  scale: number;
  rule: BracketRule;
  reachesTarget?: (t: number, df: number) => boolean;
  /** Whether the pair residual may read this target: the probability itself, a normal double at its scale. */
  readsPair: boolean;
}

/** A tail target `scaled` = q · `scale`; `exact` is false where forming it rounded the probability away. */
interface TailTarget {
  scaled: number;
  scale: number;
  exact: boolean;
}

const tailTarget = (scaled: number, scale = 1, exact = true): TailTarget => ({ scaled, scale, exact });

/** From q = ¼ up the tail holds too few relative digits for a small t, so the quantile solves the mass
 *  P(0 < T < t) = `massTarget` instead, ½ − q unless the caller has it exactly, which ½ − q is from q = ¼ up. A tail target is `scaled` / `scale`, a subnormal
 *  one compared at its scale. */
function quantileEquation(q: number, tail: TailTarget, rule: BracketRule, massTarget = 0.5 - q): QuantileEquation {
  if (isCentralProbability(q)) {
    const target = massTarget;
    const reachesTarget = (t: number, df: number): boolean => studentCentralMassReaches(t, df, target);
    return { measure: studentCentralMass, target, falling: false, scale: 1, rule, reachesTarget, readsPair: readsPairResidual(target, 1) };
  }
  const { scaled, scale, exact } = tail;
  return {
    measure: (t, df) => studentUpperTail(t, df, scale),
    target: scaled,
    falling: true,
    scale,
    rule,
    readsPair: exact && readsPairResidual(scaled, scale),
  };
}

const pairTargetOf = ({ target, scale }: QuantileEquation): PairTarget => ({ scaled: target, scale });

const directionOf = (equation: QuantileEquation): number => (equation.falling ? 1 : -1);
/** Whether a measure of `value` puts t below the root. */
const isBelowRoot = (equation: QuantileEquation, value: number): boolean => directionOf(equation) * (value - equation.target) > 0;

/** Whether a cap t is below the root, read from a measure that keeps more than its rounding: the pair residual where its
 *  sign is certain, else the central mass's own test, else the rounded measure. A rounded measure at a cap can be off
 *  by more than the root's distance from it. */
function isBelowRootAtCap(equation: QuantileEquation, t: number, df: number): boolean {
  const share = equation.readsPair ? certainPairRootShare(t, df, pairTargetOf(equation), equation.falling) : undefined;
  if (share !== undefined) return share > 0;
  if (equation.reachesTarget !== undefined) return !equation.reachesTarget(t, df);
  return isBelowRoot(equation, equation.measure(t, df));
}

/** Whether the root is past a cap below the largest double: read as at the largest double where the pair polishes the
 *  root, else from the rounded measure, as the search's bisection reads it. */
const isRootPastCap = (equation: QuantileEquation, df: number, cap: number): boolean =>
  isPolishedDf(df) && equation.readsPair ? isBelowRootAtCap(equation, cap, df) : isBelowRoot(equation, equation.measure(cap, df));

/** Whether t is below the root; whether the root is a double at all is decided at the largest double, as at a cap. */
const isBelowRootAt = (equation: QuantileEquation, t: number, df: number): boolean =>
  t === Number.MAX_VALUE ? isBelowRootAtCap(equation, t, df) : isBelowRoot(equation, equation.measure(t, df));

/** A t ≥ 0 at or above the root, found by doubling from 1; NaN where the root is past the largest double. */
const upperBracket = (equation: QuantileEquation, df: number): number => equation.rule.top(1, (t) => isBelowRootAt(equation, t, df));

/** One safeguarded Newton step on ln measure(t) = ln target, kept inside [low, high]. */
function newtonStep(t: number, equation: QuantileEquation, df: number, bracket: { low: number; high: number }): number {
  const value = equation.measure(t, df);
  const direction = directionOf(equation);
  if (isBelowRoot(equation, value)) bracket.low = t;
  else bracket.high = t;
  const next = t + (direction * (Math.log(value) - Math.log(equation.target)) * value) / (studentDensity(t, df) * equation.scale);
  return next > bracket.low && next < bracket.high && Number.isFinite(next) ? next : equation.rule.midpoint(bracket.low, bracket.high);
}

/** Student's t density at 0, the normal's at an infinite ν. */
const studentDensityAtZero = (df: number): number => (df === Number.POSITIVE_INFINITY ? 1 / SQRT_2PI : studentDensity(0, df));

/** The t ≥ 0 with P(T > t) = q, for 0 < q ≤ 1/2, the target given as `tail`; a central one as `massTarget`. */
function studentUpperQuantileHalf(q: number, df: number, tail = tailTarget(q), rule = TO_LARGEST_DOUBLE, massTarget = 0.5 - q): number {
  if (massTarget === 0) return 0;
  const equation = quantileEquation(q, tail, rule, massTarget);
  const bracket = { low: 0, high: upperBracket(equation, df) };
  if (Number.isNaN(bracket.high)) return Number.NaN;
  // Every root past a cap answers the cap, however near the search's last point below it comes.
  if (bracket.high === rule.cap && rule.cap < Number.MAX_VALUE && isRootPastCap(equation, df, rule.cap)) return rule.cap;
  // A halved target can round to 0 while its scaled form does not; the seed then starts from the smallest double.
  const seed = tail.scaled > 0 ? Math.max(q, Number.MIN_VALUE) : q;
  const state = { t: Math.min(Math.max(normalUpperQuantile(seed), 0), bracket.high) };
  for (let step = 0; step < MAX_ITERATIONS; step += 1) {
    const next = newtonStep(state.t, equation, df, bracket);
    const converged = Math.abs(next - state.t) <= RELATIVE_STEP * Math.abs(next);
    state.t = next;
    if (converged) break;
  }
  // Bounded by the rule's cap, not the bracket: the rounded measure can stop the doubling a few units short of the root.
  return equation.readsPair ? Math.min(polishedStudentRoot(state.t, df, pairTargetOf(equation), equation.falling), rule.cap) : state.t;
}

/** The t with P(T > t) = q, for 0 < q < 1. */
export function studentUpperQuantile(q: number, df: number): number {
  if (q > 0.5) return negate(studentUpperQuantileHalf(1 - q, df));
  return studentUpperQuantileHalf(q, df, upperTarget(q));
}

/** P(T > t) = q's tail target, at the scale that keeps a subnormal q's digits. */
function upperTarget(q: number): TailTarget {
  const scale = targetScale(q);
  return tailTarget(q * scale, scale);
}

/** The polish step from the largest double toward a root past it, as a share of it, for the tail target the search
 *  reads; undefined where the search does not read the pair residual there. */
function shareFromLargest(q: number, df: number, tail: TailTarget): number | undefined {
  const equation = quantileEquation(q, tail, TO_LARGEST_DOUBLE);
  return equation.readsPair ? pairRootShare(Number.MAX_VALUE, df, pairTargetOf(equation), equation.falling) : undefined;
}

/** `shareFromLargest` for P(T > t) = q, 0 < q ≤ ½, and for P(|T| > t) = p. */
export const upperShareFromLargest = (q: number, df: number): number | undefined => shareFromLargest(q, df, upperTarget(q));
export const twoTailShareFromLargest = (p: number, df: number): number | undefined => shareFromLargest(p / 2, df, halvedTarget(p, df));

/** The t with P(T > t) = q for a normal q, its bracket stopped below the largest double: the cap is answered where
 *  the root is past it. */
export function cappedStudentUpperQuantile(q: number, df: number): number {
  if (q > 0.5) return negate(studentUpperQuantileHalf(1 - q, df, tailTarget(1 - q), CAPPED_BELOW_LARGEST));
  return studentUpperQuantileHalf(q, df, tailTarget(q), CAPPED_BELOW_LARGEST);
}

/** The t ≥ 0 with P(|T| > t) = 1 − level for 0 < level < 1. In the body the mass P(0 < T < t) = level/2 is solved
 *  from the level itself: below a level of ½, ½ − (1 − level)/2 loses what 1 − level rounded away, which a tiny ν
 *  magnifies many times in t. From ½ up the two targets are the same double. Where the mass has a closed form to a
 *  double's digits (a tiny ν, or a mass linear in t), t comes from it (small-level-critical-math), always below the
 *  cap, and at a fractional ν is polished on the mass as the search's root is, so the two routes meet in order. */
function criticalOfLevel(level: number, df: number, rule: BracketRule): number {
  const closed = tinyFreedomCritical(level, df) ?? linearCritical(level, df, studentDensityAtZero(df));
  if (closed === null) return studentUpperQuantileHalf((1 - level) / 2, df, tailTarget((1 - level) / 2), rule, level / 2);
  // level / 2 itself may round, so the scale is chosen from the level against twice the smallest normal double.
  const scale = level < 2 * SMALLEST_NORMAL ? SUBNORMAL_TARGET_SCALE : 1;
  return polishedStudentRoot(closed, df, { scaled: (level * scale) / 2, scale }, false);
}

export const studentCritical = (level: number, df: number): number => criticalOfLevel(level, df, TO_LARGEST_DOUBLE);

/** `studentCritical(level, df)` as a normal mantissa times a power of two where it is below the normal doubles, so a
 *  product with a large scale keeps its digits; otherwise null. */
export const subnormalStudentCritical = (level: number, df: number): ScaledNumber | null => subnormalLinearCritical(level, polishedDensityAtZero(df));

// A power of two where the mass is linear in t to far past a double's digits, and f(0)·t is a normal double, exact.
const LINEAR_REFERENCE_T = 2 ** -600;

/** f(0) as a polished root reads it: the rounded density over one plus the polish step where the mass is linear, a
 *  step that is the same at every t there. A subnormal critical value then meets the polished normal ones in order. */
function polishedDensityAtZero(df: number): number {
  const density = studentDensityAtZero(df);
  const share = pairRootShare(LINEAR_REFERENCE_T, df, { scaled: density * LINEAR_REFERENCE_T, scale: 1 }, false);
  return share === undefined ? density : density / (1 + share);
}

/** `studentCritical` with its bracket stopped below the largest double, as `cappedStudentUpperQuantile`'s. */
export const cappedStudentCritical = (level: number, df: number): number => criticalOfLevel(level, df, CAPPED_BELOW_LARGEST);

/** Whether `cappedStudentCritical(level, df)`'s root, for 0 < level < 1, is past its cap, so that it answers the cap.
 *  It agrees with the search's root: where that is polished, the side is read as the largest double's is; elsewhere
 *  from the rounded measure, as the search's bisection reads it. */
export function isCappedStudentCriticalPastCap(level: number, df: number): boolean {
  const tail = (1 - level) / 2;
  return isRootPastCap(quantileEquation(tail, tailTarget(tail), CAPPED_BELOW_LARGEST, level / 2), df, BRACKET_CAP);
}

/** The t ≥ 0 with P(|T| > t) = p, for 0 < p ≤ 1: the upper tail's quantile at p / 2. Where the root is polished, a p
 *  whose half is below the normal doubles is halved after it is scaled, so the half keeps its last bit and is read as
 *  the one tail's target at that half is. */
export const studentTwoTailQuantile = (p: number, df: number): number => studentUpperQuantileHalf(p / 2, df, halvedTarget(p, df));

/** p / 2's tail target, exact where halving the scaled p loses nothing. */
function halvedTarget(p: number, df: number): TailTarget {
  const scale = halvedTargetScale(p, df);
  const half = (p * scale) / 2;
  return tailTarget(half, scale, half * 2 === p * scale);
}

/** The scale p is halved at: p / 2 may round up to the smallest normal double, so it is p that is tested, against
 *  twice that. An unpolished root keeps the one-tail scale of p itself: its search at the scaled half and the one at the
 *  smallest normal half are not ordered. */
const halvedTargetScale = (p: number, df: number): number =>
  p < SMALLEST_NORMAL || (p < 2 * SMALLEST_NORMAL && isPolishedDf(df)) ? SUBNORMAL_TARGET_SCALE : 1;

/** The t with P(T ≤ t) = p, for 0 < p < 1. */
export const studentQuantile = (p: number, df: number): number => negate(studentUpperQuantile(p, df));

// ---------------------------------------------------------------- t-test

export interface SampleSummary {
  count: number;
  mean: number;
  /** The sample variance, divided by n − 1. */
  variance: number;
}

export function summarize(values: number[]): SampleSummary {
  const count = values.length;
  const mean = sampleMean(values);
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (count - 1);
  return { count, mean, variance };
}

export interface TStatistic {
  t: number;
  df: number;
}

/** Paired: the one-sample t of the differences. */
export function pairedT(differences: number[]): TStatistic {
  const { count, mean, variance } = summarize(differences);
  return { t: mean / Math.sqrt(variance / count), df: count - 1 };
}

/** Two samples with a pooled (equal) variance. */
export function pooledT(first: SampleSummary, second: SampleSummary): TStatistic {
  const df = first.count + second.count - 2;
  const pooled = ((first.count - 1) * first.variance + (second.count - 1) * second.variance) / df;
  return { t: (first.mean - second.mean) / Math.sqrt(pooled * (1 / first.count + 1 / second.count)), df };
}

/** Two samples with unequal variances (Welch). The Welch–Satterthwaite df is not rounded. */
export function welchT(first: SampleSummary, second: SampleSummary): TStatistic {
  const firstShare = first.variance / first.count;
  const secondShare = second.variance / second.count;
  const df = (firstShare + secondShare) ** 2 / (firstShare ** 2 / (first.count - 1) + secondShare ** 2 / (second.count - 1));
  return { t: (first.mean - second.mean) / Math.sqrt(firstShare + secondShare), df };
}

/** The p-value of a t statistic: one tail, or both. */
export const tTestProbability = ({ t, df }: TStatistic, tails: 1 | 2): number =>
  tails === 1 ? studentUpperTail(Math.abs(t), df) : doubledStudentTail(Math.abs(t), df);
