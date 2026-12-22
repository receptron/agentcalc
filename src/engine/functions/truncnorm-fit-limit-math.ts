/**
 * Whether truncnorm's likelihood, cut at the smallest and largest value, has a peak at a finite scale. On those values
 * truncnorm is the family e^(η₁x + η₂x²) with η₂ < 0; its edge η₂ = 0 holds the uniform and the tilted exponentials,
 * which a growing scale reaches. The loglik is concave in (η₁, η₂), so a peak lies inside exactly where the slope in
 * η₂ at the edge's best point is negative: where the data's mean square is below that best point's. With loc held the
 * family is e^(η₂(x − loc)²) alone and its edge is the uniform. Pure.
 */

import { gaussRule, type GaussRule } from "./gauss-nodes-math";
import { exactSum } from "./exact-residual-math";
import { numpyMean } from "./numpy-sum";

const HALF = 0.5;
// Up to this tilt the moments come from the rule, which is exact to rounding there; past it the closed forms do not cancel.
const RULE_TILT = 1;
const NODES = 16;
const MAX_HALVINGS = 2000;

/** The n-point Gauss–Legendre rule on [−1, 1]. */
function legendreRule(): GaussRule {
  const rule = gaussRule("legendre", NODES, 0);
  if (rule === null) throw new Error(`no ${NODES}-point Gauss–Legendre rule`);
  return rule;
}
const RULE = legendreRule();

/** E[v] and E[v²] for the density proportional to e^(s·v) on [0, 1]. */
interface Moments {
  mean: number;
  square: number;
}

/** The moments by the rule, for |s| up to RULE_TILT. */
function ruleMoments(s: number): Moments {
  const points = RULE.nodes.map((node, index) => ({ v: HALF + HALF * node, w: (RULE.weights[index] ?? 0) * Math.exp(s * (HALF + HALF * node)) }));
  const [mass, first, second] = points.reduce(([m, f, q], { v, w }) => [m + w, f + w * v, q + w * v * v], [0, 0, 0]);
  return { mean: first / mass, square: second / mass };
}

/** The moments in closed form for s above RULE_TILT, e = e^(−s) and its terms each a share of the whole. */
function closedMoments(s: number): Moments {
  const e = Math.exp(-s);
  const rest = 1 - e;
  return { mean: 1 / rest - 1 / s, square: (1 - 2 / s + (2 / (s * s)) * rest) / rest };
}

/** The moments at tilt s; a negative tilt is the mirror v → 1 − v of the positive one. */
function tiltedMoments(s: number): Moments {
  if (Math.abs(s) <= RULE_TILT) return ruleMoments(s);
  if (s > 0) return closedMoments(s);
  const mirror = closedMoments(-s);
  return { mean: 1 - mirror.mean, square: 1 - 2 * mirror.mean + mirror.square };
}

/** The tilt whose mean is `mean` in (0, 1), by halving: the mean rises with the tilt, past 1 − 1/s above 0. */
function tiltOfMean(mean: number): number {
  const bounds = { low: -1 / mean - 1, high: 1 / (1 - mean) + 1 };
  for (let step = 0; step < MAX_HALVINGS; step += 1) {
    const middle = bounds.low + (bounds.high - bounds.low) / 2;
    if (middle <= bounds.low || middle >= bounds.high) break;
    if (tiltedMoments(middle).mean < mean) bounds.low = middle;
    else bounds.high = middle;
  }
  return bounds.low + (bounds.high - bounds.low) / 2;
}

// Sums of up to four terms per value stay this far below the largest double, so their running totals cannot overflow.
const SUM_HEADROOM_EXPONENT = 1020;
const TERMS_PER_VALUE = 4;

/** The power of two that brings the data down far enough that a sum of four terms per value stays finite; 1 for data
 *  of modest size, so that no small value is rounded away. Scaling by it is exact for data that large. */
function downScale(values: number[]): number {
  const largest = values.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  const exponent = Math.ceil(Math.log2(TERMS_PER_VALUE * values.length)) + Math.ceil(Math.log2(largest));
  return 2 ** -Math.max(0, exponent - SUM_HEADROOM_EXPONENT);
}

/** Whether truncnorm's likelihood on `values` (two or more distinct) peaks at a finite scale, with loc free or held. */
export function hasFiniteTruncnormPeak(values: number[], held: number | null): boolean {
  const scale = downScale(values);
  if (scale === 1) return hasPeakAtScale(values, held);
  return hasPeakAtScale(
    values.map((x) => x * scale),
    held === null ? null : held * scale,
  );
}

/** held − least as reach × factor: halved first where the difference itself would overflow. */
function reachOf(held: number, least: number): { reach: number; factor: number } {
  const reach = held - least;
  return Number.isFinite(reach) ? { reach, factor: 1 } : { reach: HALF * held - HALF * least, factor: 2 };
}

/** 2·c·m for c = (held − least)/width and the mean offset m: 0 where m is, and from logs where c alone overflows. */
function centreTimesOffset(held: number, least: number, width: number, meanOffset: number): number {
  if (meanOffset === 0) return 0;
  const { reach, factor } = reachOf(held, least);
  const product = (reach / width) * (2 * factor * meanOffset);
  if (Number.isFinite(product)) return product;
  const logMagnitude = Math.log(Math.abs(2 * factor * meanOffset)) + Math.log(Math.abs(reach)) - Math.log(width);
  return Math.sign(meanOffset * reach) * Math.exp(logMagnitude);
}

function hasPeakAtScale(values: number[], held: number | null): boolean {
  const least = values.reduce((low, x) => Math.min(low, x), Infinity);
  const greatest = values.reduce((high, x) => Math.max(high, x), -Infinity);
  const width = greatest - least;
  const placed = values.map((x) => (x - least) / width);
  if (held !== null) {
    // mean (v − c)² below the uniform's, its c² cancelled out; mean v − ½ is Σ(2x − least − greatest), rounded once,
    // as a far c multiplies its rounding.
    const meanOffset = exactSum(values.flatMap((x) => [x, x, -least, -greatest])) / (2 * width) / values.length;
    return numpyMean(placed.map((v) => v * v)) - 1 / 3 < centreTimesOffset(held, least, width, meanOffset);
  }
  return numpyMean(placed.map((v) => v * v)) < tiltedMoments(tiltOfMean(numpyMean(placed))).square;
}
