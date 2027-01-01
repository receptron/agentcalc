/**
 * truncnorm's scale with loc held at or past an end of the data, its cut at the smallest and largest value. Mirrored so
 * loc lies at or past the largest value M, the density on [m, M] is e^(−κ·q) with q = d(d + 2g), d = M − x, g = loc − M
 * and κ = 1/(2·scale²): the square about loc less its least value, which cancels nothing however far loc lies. The
 * loglik is concave in κ, and its slope is q's mean under the density less its sample mean, which falls as κ grows: the
 * peak is that slope's root, bisected in log κ. At a gentle tilt the slope is the uniform's, summed exactly, plus its
 * change, integrated from expm1; at a steep one, the moments of d themselves over panels. Pure.
 */

import { twoProduct, twoSum, type DoubleDouble } from "./double-double-math";
import { exactSum, partialsSum, withTerm } from "./exact-residual-math";
import { scaleExponent } from "./equilibration";
import { gaussRule, type GaussRule } from "./gauss-nodes-math";

const HALF = 0.5;
const THIRD = 1 / 3;
const NODES = 20;
/** Past this many units of κ·q a panel's density is below e^−PANELS of the most: nothing a double sum keeps. */
const PANELS = 40;
/** Steps of this many binary orders bracket the root before bisection. */
const BRACKET_STEP = 16;
const MAX_BRACKET_STEPS = 140;
const BISECTIONS = 64;
/** The solve answers only for a slope at κ = 0 of at least this, in units where the width is in [1, 2): a smaller one,
 *  or the tilts beside it, may lie among the subnormals, where products lose their digits. Conservative: refused
 *  slopes include some a finer arithmetic would resolve. */
const SMALLEST_SLOPE = 2 ** -960;
/** The least κ the solve answers, in the same units: below, κ and its products with d keep too few digits. */
const SMALLEST_KAPPA = 2 ** -960;

function legendreRule(): GaussRule {
  const rule = gaussRule("legendre", NODES, 0);
  if (rule === null) throw new Error(`no ${NODES}-point Gauss–Legendre rule`);
  return rule;
}
const RULE = legendreRule();

/** The data seen from loc's end, in units a power of two apart from the user's: the width, loc's gap past the end,
 *  the sample means of d² and d, and the slope at κ = 0 (q's uniform mean less its sample mean). */
interface HeldSample {
  width: number;
  gap: number;
  meanSquare: number;
  meanD: number;
  uniformSlope: number;
}

/** The slope at κ and the log of e^(−κ·q)'s mean over the width. */
interface AtKappa {
  slope: number;
  logMeanMass: number;
}

const qOf = (kappa: number, d: number, gap: number): number => kappa * d * (d + 2 * gap);

/** Gentle tilt: the uniform slope plus E_κ[q] − E_0[q] = ∫(q − q̄₀)·t / ∫(1 + t), t = expm1(−κ·q), which keeps its
 *  digits however slight the tilt. */
function gentle(kappa: number, { width, gap, uniformSlope }: HeldSample): AtKappa {
  const [half, uniformQ] = [HALF * width, THIRD * width * width + gap * width];
  const sums = RULE.nodes.reduce(
    (acc, node, index) => {
      const [weight, d] = [RULE.weights[index] ?? 0, half + half * node];
      const t = Math.expm1(-qOf(kappa, d, gap));
      return { change: acc.change + weight * (d * (d + 2 * gap) - uniformQ) * t, tilt: acc.tilt + weight * t };
    },
    { change: 0, tilt: 0 },
  );
  return { slope: uniformSlope + sums.change / (2 + sums.tilt), logMeanMass: Math.log1p(HALF * sums.tilt) };
}

/** Where q = level / κ, d from the stable root of d² + 2gd = level / κ. */
const reachAt = (kappa: number, level: number, gap: number): number => {
  const target = level / kappa;
  return target / (gap + Math.hypot(gap, Math.sqrt(target)));
};

/** The panel ends: where κ·q passes each whole number up to PANELS, within the width. */
function panelEnds(kappa: number, { width, gap }: HeldSample): number[] {
  const inner = Array.from({ length: PANELS }, (_, level) => reachAt(kappa, level + 1, gap)).filter((end) => end < width);
  return [0, ...inner, width];
}

/** Steep tilt: E[d²] and E[d] over panels of one unit of κ·q each, d's mean taken directly so a crowded end keeps it. */
function steep(kappa: number, sample: HeldSample): AtKappa {
  const ends = panelEnds(kappa, sample);
  const sums = ends.slice(1).reduce(
    (acc, end, panel) => {
      const start = ends[panel] ?? 0;
      return RULE.nodes.reduce((inner, node, index) => {
        const d = HALF * (start + end) + HALF * (end - start) * node;
        const mass = (RULE.weights[index] ?? 0) * HALF * (end - start) * Math.exp(-qOf(kappa, d, sample.gap));
        return { mass: inner.mass + mass, first: inner.first + mass * d, square: inner.square + mass * d * d };
      }, acc);
    },
    { mass: 0, first: 0, square: 0 },
  );
  const slope = sums.square / sums.mass - sample.meanSquare + 2 * sample.gap * (sums.first / sums.mass - sample.meanD);
  return { slope, logMeanMass: Math.log(sums.mass / sample.width) };
}

const atKappa = (kappa: number, sample: HeldSample): AtKappa => (qOf(kappa, sample.width, sample.gap) <= 1 ? gentle(kappa, sample) : steep(kappa, sample));

const ddDifference = (p: number, q: number): DoubleDouble => {
  const [hi, lo] = twoSum(p, -q);
  return { hi, lo };
};

/** Σd and Σd² as exact running sums, each d = most − x exact as a pair: their storage stays bounded however long the
 *  sample. */
function sumsOfD(scaled: number[], most: number): { first: number[]; square: number[] } {
  return scaled.reduce<{ first: number[]; square: number[] }>(
    (acc, x) => {
      const d = ddDifference(most, x);
      const parts = [...twoProduct(d.hi, d.hi), ...twoProduct(2 * d.hi, d.lo), ...twoProduct(d.lo, d.lo)];
      return { first: [d.hi, d.lo].reduce(withTerm, acc.first), square: parts.reduce(withTerm, acc.square) };
    },
    { first: [], square: [] },
  );
}

/** p·q exactly, as the parts of each product of their halves. */
const pairProduct = (p: DoubleDouble, q: DoubleDouble): number[] => [
  ...twoProduct(p.hi, q.hi),
  ...twoProduct(p.hi, q.lo),
  ...twoProduct(p.lo, q.hi),
  ...twoProduct(p.lo, q.lo),
];

/** The slope at κ = 0 times 3n, n·w² + 3n·g·w − 3Σd² − 6g·Σd, rounded once from exact terms: near the uniform it is a
 *  difference of terms far larger than itself, and exactly 0 where the sample's mean square is the uniform's. */
function uniformSlopeTimes3n(count: number, width: DoubleDouble, gap: DoubleDouble, sums: { first: number[]; square: number[] }): number {
  const tripled = sums.first.flatMap((partial) => twoProduct(-3, partial));
  const terms = [
    ...pairProduct(width, width).flatMap((part) => twoProduct(count, part)),
    ...pairProduct(gap, width).flatMap((part) => twoProduct(3 * count, part)),
    ...sums.square.flatMap((partial) => twoProduct(-3, partial)),
    ...tripled.flatMap((part) => pairProduct({ hi: 2 * gap.hi, lo: 2 * gap.lo }, { hi: part, lo: 0 })),
  ];
  return exactSum(terms);
}

export const smallest = (values: number[]): number => values.reduce((least, x) => Math.min(least, x), Infinity);
export const largest = (values: number[]): number => values.reduce((most, x) => Math.max(most, x), -Infinity);

/** Whether x times the power of two `unit` is exact: not rounded into the subnormals or past the largest double. */
const scalesExactly = (x: number, unit: number): boolean => (x * unit) / unit === x;

/** The sample seen from loc at or past its largest value, scaled by `unit`; none for a loc inside the data, or data
 *  or loc that the units would round. */
function heldSample(values: number[], loc: number, unit: number): HeldSample | null {
  if (![...values, loc].every((x) => scalesExactly(x, unit))) return null;
  const scaled = values.map((x) => x * unit);
  const [least, most, held] = [smallest(scaled), largest(scaled), loc * unit];
  const [width, gap, sums] = [ddDifference(most, least), ddDifference(held, most), sumsOfD(scaled, most)];
  const count = scaled.length;
  const sample = {
    width: width.hi + width.lo,
    gap: gap.hi + gap.lo,
    meanSquare: partialsSum(sums.square) / count,
    meanD: partialsSum(sums.first) / count,
    uniformSlope: uniformSlopeTimes3n(count, width, gap, sums) / (3 * count),
  };
  return Object.values(sample).every(Number.isFinite) && sample.width > 0 && sample.gap >= 0 ? sample : null;
}

/** log2 κ at the first of a run of BRACKET_STEP-order steps from `start` on which the slope has `sign`. */
function bracketEnd(sample: HeldSample, start: number, step: number, sign: number): number | null {
  const steps = Array.from({ length: MAX_BRACKET_STEPS }, (_, at) => start + at * step);
  return steps.find((exponent) => Math.sign(atKappa(2 ** exponent, sample).slope) === sign) ?? null;
}

/** log2 of the κ at which the slope turns from positive to negative, bisected between the bracket's ends. */
function rootExponent(sample: HeldSample): number | null {
  const start = -Math.log2(sample.width * (sample.width + 2 * sample.gap));
  const low = bracketEnd(sample, start, -BRACKET_STEP, 1);
  const high = bracketEnd(sample, start, BRACKET_STEP, -1);
  if (low === null || high === null) return null;
  const [, root] = Array.from({ length: BISECTIONS }).reduce<[number, number]>(
    ([below, above]) => {
      const middle = HALF * (below + above);
      return atKappa(2 ** middle, sample).slope > 0 ? [middle, above] : [below, middle];
    },
    [low, high],
  );
  return root;
}

/** The peak's scale in the user's units, and its loglik in the solver's: the data times `unit`, a power of two. */
export interface HeldPeak {
  scale: number;
  unit: number;
  scaledLoglik: number;
}

/** The loglik at κ in the solver's units: −n·(log width + κ·mean q + log of the density's mean mass). */
function loglikAt(kappa: number, sample: HeldSample, count: number): number {
  const meanQ = sample.meanSquare + 2 * sample.gap * sample.meanD;
  return -count * (Math.log(sample.width) + kappa * meanQ + atKappa(kappa, sample).logMeanMass);
}

/** truncnorm's peak with loc held at or past an end of `values` (two or more distinct), in the user's units; null where
 *  the loglik has no peak at a finite scale or the units leave the doubles. */
export function heldTruncnormPeak(values: number[], loc: number): HeldPeak | null {
  const mirrored = loc <= smallest(values);
  const [data, held] = mirrored ? [values.map((x) => -x), -loc] : [values, loc];
  const unit = 2 ** -scaleExponent([largest(data) - smallest(data)]);
  const sample = Number.isFinite(unit) ? heldSample(data, held, unit) : null;
  if (sample === null || !(sample.uniformSlope >= SMALLEST_SLOPE)) return null;
  // The slope falls as κ grows, so its sign at the least κ says on which side of it the root lies.
  if (!(atKappa(SMALLEST_KAPPA, sample).slope > 0)) return null;
  const exponent = rootExponent(sample);
  if (exponent === null) return null;
  // 1/κ may overflow where its root does not.
  const [scale, scaledLoglik] = [2 ** (-(exponent + 1) / 2) / unit, loglikAt(2 ** exponent, sample, values.length)];
  return Number.isFinite(scale) && scale > 0 && Number.isFinite(scaledLoglik) ? { scale, unit, scaledLoglik } : null;
}
