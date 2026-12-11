/**
 * ODDSRATIO's and RELATIVERISK's rules, as scipy.stats.contingency's odds_ratio and relative_risk answer
 * them with their confidence intervals. The conditional odds ratio is the noncentrality of Fisher's
 * noncentral hypergeometric law of the top-left count (its margins fixed) whose mean is that count, and
 * its interval Fisher's exact limits from the same law's tails; the sample odds ratio's interval is
 * Woolf's, normal on its log, and the relative risk's Katz's.
 */

import { normalQuantile } from "./distribution-math";
import type { FisherAlternative } from "./fisher-exact-math";

export type OddsRatioKind = "conditional" | "sample";
export const ODDS_RATIO_KINDS: readonly OddsRatioKind[] = ["conditional", "sample"];

/** An estimate and its confidence interval. */
export interface Estimate {
  statistic: number;
  low: number;
  high: number;
}

export interface IntervalOptions {
  confidence: number;
  alternative: FisherAlternative;
}

// The bracket around a root grows or shrinks the odds ratio by this factor, as scipy's search does.
const BRACKET_STEP = Math.LN2;
// Halving a bracket of one step this often leaves it below the spacing of doubles near 1.
const BISECTIONS = 60;

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The top-left count's support and the log of its central hypergeometric weights, up to a constant. */
interface Support {
  lowest: number;
  logWeights: number[];
}

/** Each weight from the one before by the ratio P(k + 1) / P(k) = (K − k)(n − k) / ((k + 1)(N − K − n + k + 1)),
 *  summed in logs: far tails of a large table stay finite where the probabilities themselves underflow. */
function supportOf([a = 0, b = 0, c = 0, d = 0]: readonly number[]): Support {
  const [rowTotal, columnTotal, otherRows] = [a + b, a + c, c + d];
  const lowest = Math.max(0, columnTotal - otherRows);
  const highest = Math.min(rowTotal, columnTotal);
  const steps = Array.from({ length: highest - lowest }, (_, offset) => {
    const k = lowest + offset;
    return Math.log(((rowTotal - k) * (columnTotal - k)) / ((k + 1) * (otherRows - columnTotal + k + 1)));
  });
  const running = { total: 0 };
  return { lowest, logWeights: [0, ...steps.map((step) => (running.total += step))] };
}

/** Each count's probability under the noncentral law with log odds ratio t. */
function noncentral({ logWeights }: Support, t: number): number[] {
  const logs = logWeights.map((logWeight, k) => logWeight + k * t);
  const top = logs.reduce((largest, value) => Math.max(largest, value), -Infinity);
  const weights = logs.map((value) => Math.exp(value - top));
  const total = sum(weights);
  return weights.map((weight) => weight / total);
}

const meanAt = (support: Support, t: number): number => support.lowest + sum(noncentral(support, t).map((p, k) => p * k));

/** P(X ≤ x) and P(X ≥ x) under the noncentral law, each summed from its own end. */
const lowerTailAt = (support: Support, x: number, t: number): number => sum(noncentral(support, t).slice(0, x - support.lowest + 1));
const upperTailAt = (support: Support, x: number, t: number): number => sum(noncentral(support, t).slice(x - support.lowest));

/** The t where an increasing `f` crosses 0: bracketed by steps from 0, as scipy's search, then bisected. */
function rootOf(f: (t: number) => number): number {
  const start = f(0);
  if (start === 0) return 0;
  const direction = start > 0 ? -1 : 1;
  const bracket = { near: 0, far: direction * BRACKET_STEP };
  while (Math.sign(f(bracket.far)) === Math.sign(start)) [bracket.near, bracket.far] = [bracket.far, bracket.far + direction * BRACKET_STEP];
  Array.from({ length: BISECTIONS }).forEach(() => {
    const middle = (bracket.near + bracket.far) / 2;
    if (Math.sign(f(middle)) === Math.sign(start)) bracket.near = middle;
    else bracket.far = middle;
  });
  return (bracket.near + bracket.far) / 2;
}

const hasEmptyLine = ([a = 0, b = 0, c = 0, d = 0]: readonly number[]): boolean => a + b === 0 || c + d === 0 || a + c === 0 || b + d === 0;

/** scipy's sample odds ratio a·d / (b·c): NaN where both are 0, infinite where only b·c is. */
export function sampleOddsRatio([a = 0, b = 0, c = 0, d = 0]: readonly number[]): number {
  if (c > 0 && b > 0) return (a * d) / (c * b);
  return a === 0 || d === 0 ? Number.NaN : Infinity;
}

/** The conditional maximum likelihood odds ratio: 0 or infinite at either end of the support. */
function conditionalOddsRatio(counts: readonly number[], support: Support): number {
  const [a = 0] = counts;
  if (a === support.lowest) return 0;
  if (a === support.lowest + support.logWeights.length - 1) return Infinity;
  return Math.exp(rootOf((t) => meanAt(support, t) - a));
}

/** The one-sided shares of the interval: half the rest each when two-sided, the whole rest on one side. */
function tailShares({ confidence, alternative }: IntervalOptions): { lower: number | null; upper: number | null } {
  const rest = 1 - confidence;
  if (alternative === "less") return { lower: null, upper: rest };
  return alternative === "greater" ? { lower: rest, upper: null } : { lower: rest / 2, upper: rest / 2 };
}

/** Fisher's exact limits: the odds ratios whose upper (lower) tail at the observed count is the share. */
function exactInterval(counts: readonly number[], support: Support, options: IntervalOptions): [number, number] {
  const [a = 0] = counts;
  const sample = sampleOddsRatio(counts);
  const { lower, upper } = tailShares(options);
  const low = lower === null || sample === 0 ? 0 : Math.exp(rootOf((t) => upperTailAt(support, a, t) - lower));
  const high = upper === null || sample === Infinity ? Infinity : Math.exp(rootOf((t) => upper - lowerTailAt(support, a, t)));
  return [low, high];
}

/** Woolf's interval: the log odds ratio ± z·√(1/a + 1/b + 1/c + 1/d). */
function woolfInterval(counts: readonly number[], options: IntervalOptions): [number, number] {
  const logRatio = Math.log(sampleOddsRatio(counts));
  const spread = Math.sqrt(sum(counts.map((count) => 1 / count)));
  const z = options.alternative === "two-sided" ? normalQuantile(0.5 * options.confidence + 0.5) : normalQuantile(options.confidence);
  const low = options.alternative === "less" ? 0 : Math.exp(logRatio - z * spread);
  return [low, options.alternative === "greater" ? Infinity : Math.exp(logRatio + z * spread)];
}

/** ODDSRATIO over the counts a, b, c, d of [[a, b], [c, d]], whole and not negative. A row or column of
 *  zeros leaves nothing to estimate: NaN and the interval from 0 to infinity, as scipy. */
export function oddsRatio(counts: readonly number[], kind: OddsRatioKind, options: IntervalOptions): Estimate {
  if (hasEmptyLine(counts)) return { statistic: Number.NaN, low: 0, high: Infinity };
  if (kind === "sample") {
    const [low, high] = woolfInterval(counts, options);
    return { statistic: sampleOddsRatio(counts), low, high };
  }
  const support = supportOf(counts);
  const [low, high] = exactInterval(counts, support, options);
  return { statistic: conditionalOddsRatio(counts, support), low, high };
}

export interface Exposure {
  cases: number;
  total: number;
}

/** RELATIVERISK: the exposed share of cases over the control share, with Katz's interval, the log risk
 *  ratio ± z·√(1/a − 1/n₁ + 1/c − 1/n₂). No cases on one side or both give scipy's 0, infinity, NaN
 *  and its NaN interval ends. */
export function relativeRisk(exposed: Exposure, control: Exposure, confidence: number): Estimate {
  if (exposed.cases === 0 && control.cases === 0) return { statistic: Number.NaN, low: Number.NaN, high: Number.NaN };
  if (exposed.cases === 0) return { statistic: 0, low: 0, high: Number.NaN };
  if (control.cases === 0) return { statistic: Infinity, low: Number.NaN, high: Infinity };
  const ratio = exposed.cases / exposed.total / (control.cases / control.total);
  const spread = Math.sqrt(1 / exposed.cases - 1 / exposed.total + 1 / control.cases - 1 / control.total);
  const delta = normalQuantile(1 - (1 - confidence) / 2) * spread;
  return { statistic: ratio, low: ratio * Math.exp(-delta), high: ratio * Math.exp(delta) };
}
