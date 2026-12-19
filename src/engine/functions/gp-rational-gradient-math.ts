/**
 * The rational quadratic's two derivatives for one pair of points, before the amplitude: d k / d log length_scale
 * and d k / d log α. Where scikit-learn 1.10.0's own expressions stay finite they are used as it writes them, in its
 * order, so its rounding is kept; elsewhere the same derivatives are written through q = d / l² and the kernel's
 * r = d / (2 α l²), so that no intermediate overflows. Pure.
 */

import type { KernelSettings } from "./gp-kernel-math";

export interface RationalTerms {
  length: number;
  shape: number;
}

const isPositiveFinite = (value: number): boolean => Number.isFinite(value) && value > 0;

/** scikit-learn's d · k / (l² · base) and k · (−α · log(base) + d / (2 l² · base)); null where an intermediate
 *  leaves the doubles or reaches 0, or a result is not finite. */
function asScikitLearnWrites(d: number, k: number, { lengthScale, shape }: KernelSettings): RationalTerms | null {
  const squared = lengthScale ** 2;
  const base = 1 + d / (2 * shape * squared);
  if (![squared, base, squared * base, 2 * squared * base].every(isPositiveFinite)) return null;
  const terms = { length: (d * k) / (squared * base), shape: k * (-shape * Math.log(base) + d / (2 * squared * base)) };
  return Number.isFinite(terms.length) && Number.isFinite(terms.shape) ? terms : null;
}

/** The same derivatives through q and r: k · q / (1 + r) and k · (q / (1 + r) / 2 − α · log(1 + r)), or, where q
 *  overflows, k · 2α · r / (1 + r) and k · α · (r / (1 + r) − log(1 + r)), each product taken after the fraction. */
function throughRatios(d: number, k: number, { lengthScale, shape }: KernelSettings): RationalTerms {
  const q = d / lengthScale ** 2;
  const r = d / (2 * shape * lengthScale ** 2);
  const fraction = r / (1 + r);
  const logged = shape * Math.log(1 + r);
  if (Number.isFinite(q)) return { length: k * (q / (1 + r)), shape: k * (q / (1 + r) / 2 - logged) };
  return { length: k * 2 * (shape * fraction), shape: k * (shape * fraction - logged) };
}

/** Both derivatives for a pair at squared distance d whose correlation is k. */
export const rationalTerms = (d: number, k: number, settings: KernelSettings): RationalTerms =>
  asScikitLearnWrites(d, k, settings) ?? throughRatios(d, k, settings);
