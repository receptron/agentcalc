/**
 * Power and sample size for a two-sample t-test and for two proportions, as statsmodels'
 * TTestIndPower and NormalIndPower (with proportion_effectsize) compute them: the power from the
 * effect size and the n of the first group, and any one of effect size, n and power solved from the
 * other two. Pure.
 */

import { cappedStudentUpperQuantile, normalCdf, normalUpperQuantile, studentUpperTail } from "./distribution-math";
import { noncentralTCdf } from "./noncentral-t-math";
import { chiSquareUpperQuantile, fUpperQuantile } from "./distribution-families-math";
import { noncentralChiSquareUpper, noncentralFUpper } from "./noncentral-tails-math";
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

/** FTestAnovaPower.power: the noncentral F's mass past the critical value, k − 1 and N − k degrees of freedom, λ = f² N; NaN for N ≤ k. */
export function anovaPower(effect: number, nobs: number, alpha: number, groups: number): number {
  const [numerator, denominator] = [groups - 1, nobs - groups];
  if (!(denominator > 0)) return Number.NaN;
  return noncentralFUpper(fUpperQuantile(alpha, numerator, denominator), numerator, denominator, effect * effect * nobs);
}

/** GofChisquarePower.power: the noncentral chi-square's mass past the critical value, bins − 1 degrees of freedom, λ = w² n. */
export function chiSquarePower(effect: number, nobs: number, alpha: number, bins: number): number {
  const df = bins - 1;
  return noncentralChiSquareUpper(chiSquareUpperQuantile(alpha, df), df, effect * effect * nobs);
}
