/**
 * Power and sample size for a two-sample t-test and for two proportions, as statsmodels'
 * TTestIndPower and NormalIndPower (with proportion_effectsize) compute them: the power from the
 * effect size and the n of the first group, and any one of effect size, n and power solved from the
 * other two. Pure.
 */

import { cappedStudentUpperQuantile, normalCdf, normalUpperQuantile, studentUpperTail } from "./distribution-math";
import { noncentralTCdf } from "./noncentral-t-math";
import { chiSquareQuantile, chiSquareUpperQuantile, fQuantile, fUpperQuantile } from "./distribution-families-math";
import { noncentralChiSquareTail, noncentralFTail } from "./noncentral-tails-math";
import { SMALLEST_NORMAL } from "../decimalText";

export const ALTERNATIVES = ["two-sided", "larger", "smaller"] as const;
type Alternative = (typeof ALTERNATIVES)[number];

/** What a test is run at: its level, group 2's n over group 1's, and its alternative. */
export interface TestDesign {
  alpha: number;
  ratio: number;
  alternative: Alternative;
}

/** The power of a design at an effect size and group 1's n. */
export type PowerOf = (effect: number, nobs: number, design: TestDesign) => number;

// statsmodels searches n from 2 per group up (TTestIndPower's and NormalIndPower's start_bqexp).
export const SMALLEST_NOBS = 2;

const tailAlpha = ({ alpha, alternative }: TestDesign): number => (alternative === "two-sided" ? alpha / 2 : alpha);
const hasUpperTail = ({ alternative }: TestDesign): boolean => alternative !== "smaller";
const hasLowerTail = ({ alternative }: TestDesign): boolean => alternative !== "larger";

/** Whether the exact tail level (half alpha, two-sided) is subnormal, where the power 1 − CDF cannot resolve it. */
const hasSubnormalTail = ({ alpha, alternative }: TestDesign): boolean => alpha < (alternative === "two-sided" ? 2 : 1) * SMALLEST_NORMAL;

/** The n of one sample with group 1's and group 2's precision: 1 / (1/n₁ + 1/n₂). */
const pooledNobs = (nobs: number, ratio: number): number => 1 / (1 / nobs + 1 / (nobs * ratio));

// How far the t tail at the critical value may stray from its level before the value is taken as
// past the largest number (ν near 0 puts it there).
const CRITICAL_TOLERANCE = 1e-9;

/** The t critical value for a tail of `tail`, or NaN when there is none: ν ≤ 0, or the value past the largest number.
 *  Its bracket keeps the cap, as a critical value past it leaves a power 1 − CDF below cannot resolve. */
function tCritical(tail: number, df: number): number {
  if (!(df > 0)) return Number.NaN;
  const critical = cappedStudentUpperQuantile(tail, df);
  return Math.abs(studentUpperTail(critical, df) - tail) <= CRITICAL_TOLERANCE * tail ? critical : Number.NaN;
}

/** TTestIndPower.power: the noncentral t's mass past the critical values, ν = n₁ + n₂ − 2, δ = d √n; NaN without degrees of freedom. */
export const tTestPower: PowerOf = (effect, nobs, design) => {
  const df = nobs * (1 + design.ratio) - 2;
  const critical = hasSubnormalTail(design) ? Number.NaN : tCritical(tailAlpha(design), df);
  if (Number.isNaN(critical)) return critical;
  const noncentrality = effect * Math.sqrt(pooledNobs(nobs, design.ratio));
  const upper = hasUpperTail(design) ? 1 - noncentralTCdf(critical, df, noncentrality) : 0;
  return upper + (hasLowerTail(design) ? noncentralTCdf(-critical, df, noncentrality) : 0);
};

/** NormalIndPower.power: the normal's mass past the critical values, shifted by d √n. */
export const normalPower: PowerOf = (effect, nobs, design) => {
  const critical = normalUpperQuantile(tailAlpha(design));
  const shift = effect * Math.sqrt(pooledNobs(nobs, design.ratio));
  const upper = hasUpperTail(design) ? normalCdf(shift - critical) : 0;
  return upper + (hasLowerTail(design) ? normalCdf(-critical - shift) : 0);
};

/** proportion_effectsize: Cohen's h, 2 asin √p₁ − 2 asin √p₂. */
export const proportionEffectSize = (p1: number, p2: number): number => 2 * Math.asin(Math.sqrt(p1)) - 2 * Math.asin(Math.sqrt(p2));

/** A tail at the critical value: the upper one (the power) or the lower one (1 − power), at noncentrality λ. */
type CriticalTail = (lower: boolean, noncentrality: number) => number;

// A computed critical value whose central tail misses alpha by more than this share of the smaller of alpha and 1 − alpha is not
// trusted: rounding alone stays far below it, and a miss past it would shift every power near alpha by more than the gain asked for.
const CRITICAL_MISS = 1e-12;

/** How far the central upper tail at the computed critical value lies above alpha, from the smaller tail. */
const criticalResidual = (alpha: number, tail: CriticalTail): number => (alpha < MISS_FROM ? tail(false, 0) - alpha : 1 - alpha - tail(true, 0));

/** A power at no noncentrality is the level itself, and no noncentrality has less: rounding of the critical value is not let below it
 *  (or 1 − power above 1 − alpha); NaN when the critical value's central tail misses alpha past CRITICAL_MISS. */
function levelled(noncentrality: number, alpha: number, miss: boolean, tail: CriticalTail): number {
  if (!(Math.abs(criticalResidual(alpha, tail)) <= CRITICAL_MISS * Math.min(alpha, 1 - alpha))) return Number.NaN;
  if (noncentrality === 0) return miss ? 1 - alpha : alpha;
  if (miss) return Math.min(tail(true, noncentrality), 1 - alpha);
  return Math.max(
    powerFromSmallerTail((lower) => tail(lower, noncentrality)),
    alpha,
  );
}

/** The power as 1 − the lower tail where the upper is past one half, so it keeps the lower tail's digits near 1; the upper tail where the lower cannot be summed. */
function powerFromSmallerTail(tail: (lower: boolean) => number): number {
  const upper = tail(false);
  if (!(upper > MISS_FROM)) return upper;
  const lower = tail(true);
  return Number.isNaN(lower) ? upper : 1 - lower;
}

// From one half up, 1 − p is the smaller of p and its complement and holds the digits: for a power, and for alpha when inverting a tail.
export const MISS_FROM = 0.5;

/** FTestAnovaPower's power at noncentrality λ (1 − power, summed directly, when `miss`): the noncentral F past the critical value, k − 1 and N − k degrees of freedom; NaN for N ≤ k. */
export function anovaPowerAt(noncentrality: number, nobs: number, alpha: number, groups: number, miss = false): number {
  const [numerator, denominator] = [groups - 1, nobs - groups];
  if (!(denominator > 0)) return Number.NaN;
  const critical = alpha < MISS_FROM ? fUpperQuantile(alpha, numerator, denominator) : fQuantile(1 - alpha, numerator, denominator);
  return levelled(noncentrality, alpha, miss, (lower, at) => noncentralFTail(critical, numerator, denominator, at, lower));
}

/** GofChisquarePower's power at noncentrality λ (1 − power when `miss`): the noncentral chi-square past the critical value, bins − 1 degrees of freedom; n enters only through λ. */
export function chiSquarePowerAt(noncentrality: number, _nobs: number, alpha: number, bins: number, miss = false): number {
  const df = bins - 1;
  const critical = alpha < MISS_FROM ? chiSquareUpperQuantile(alpha, df) : chiSquareQuantile(1 - alpha, df);
  return levelled(noncentrality, alpha, miss, (lower, at) => noncentralChiSquareTail(critical, df, at, lower));
}

/** λ = effect² n as statsmodels forms it, or (effect √n)² where effect² alone would overflow or vanish. */
export function noncentralityOf(effect: number, nobs: number): number {
  const squared = effect * effect;
  return Number.isFinite(squared) && squared > 0 ? squared * nobs : (effect * Math.sqrt(nobs)) ** 2;
}

/** The effect size of noncentrality λ at n: √(λ / n), or √λ / √n where the ratio would overflow. */
export function effectOf(noncentrality: number, nobs: number): number {
  const ratio = noncentrality / nobs;
  return Number.isFinite(ratio) ? Math.sqrt(ratio) : Math.sqrt(noncentrality) / Math.sqrt(nobs);
}

/** FTestAnovaPower.power at Cohen's f and total n. */
export const anovaPower = (effect: number, nobs: number, alpha: number, groups: number): number =>
  anovaPowerAt(noncentralityOf(effect, nobs), nobs, alpha, groups);

/** GofChisquarePower.power at Cohen's w and n. */
export const chiSquarePower = (effect: number, nobs: number, alpha: number, bins: number): number =>
  chiSquarePowerAt(noncentralityOf(effect, nobs), nobs, alpha, bins);
