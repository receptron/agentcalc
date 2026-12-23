/**
 * truncnorm's scale with loc held at or past an end of the data, its cut at the smallest and largest value. Mirrored so
 * loc lies at or past the largest value M, the density on [m, M] is e^(−κ·q) with q = d(d + 2g), d = M − x, g = loc − M
 * and κ = 1/(2·scale²): the square about loc less its least value, which cancels nothing however far loc lies. The
 * loglik is concave in κ and peaks where q's mean under the density equals its sample mean; that mean falls as κ grows,
 * so the peak is the root of one monotone equation, bisected in log κ. The equation is taken in two parts, d² and d's
 * offset from the middle of [m, M], the offset over nodes paired about the middle so a slight tilt keeps its digits.
 * Pure.
 */

import { exactSum } from "./exact-residual-math";
import { gaussRule, type GaussRule } from "./gauss-nodes-math";

const HALF = 0.5;
const NODES = 20;
/** Past this many units of κ·q a panel's density is below e^−PANELS of the most: nothing a double sum keeps. */
const PANELS = 40;
/** Steps of this many binary orders bracket the root before bisection. */
const BRACKET_STEP = 16;
const MAX_BRACKET_STEPS = 140;
const BISECTIONS = 64;

function legendreRule(): GaussRule {
  const rule = gaussRule("legendre", NODES, 0);
  if (rule === null) throw new Error(`no ${NODES}-point Gauss–Legendre rule`);
  return rule;
}
const RULE = legendreRule();

/** The data seen from loc's end, in units a power of two apart from the user's. */
interface HeldSample {
  width: number;
  gap: number;
  meanSquare: number;
  meanOffset: number;
}

/** E[d²] and E[d − width/2] under e^(−κ·q), and e^(−κ·q)'s mean over the width. */
interface Moments {
  square: number;
  offset: number;
  meanMass: number;
}

const tilt = (kappa: number, d: number, gap: number): number => Math.exp(-kappa * d * (d + 2 * gap));

/** The moments over the whole width at once, nodes paired about the middle: the offset is a sum of differences each
 *  formed by expm1, so a slight tilt keeps its digits rather than vanishing beside half the width. */
function pairedMoments(kappa: number, { width, gap }: HeldSample): Moments {
  const half = HALF * width;
  const sums = RULE.nodes.reduce(
    (acc, node, index) => {
      if (node <= 0) return acc;
      const [weight, offset] = [RULE.weights[index] ?? 0, half * node];
      const [near, far] = [half - offset, half + offset];
      const [nearMass, farMass] = [tilt(kappa, near, gap), tilt(kappa, far, gap)];
      const difference = nearMass * Math.expm1(-kappa * 2 * offset * (width + 2 * gap));
      return {
        mass: acc.mass + weight * (nearMass + farMass),
        offset: acc.offset + weight * offset * difference,
        square: acc.square + weight * (near * near * nearMass + far * far * farMass),
      };
    },
    { mass: 0, offset: 0, square: 0 },
  );
  return { square: sums.square / sums.mass, offset: sums.offset / sums.mass, meanMass: HALF * sums.mass };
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

/** The moments over panels of one unit of κ·q each, where the density falls steeply from loc's end. */
function panelledMoments(kappa: number, sample: HeldSample): Moments {
  const ends = panelEnds(kappa, sample);
  const half = HALF * sample.width;
  const sums = ends.slice(1).reduce(
    (acc, end, panel) => {
      const start = ends[panel] ?? 0;
      return RULE.nodes.reduce((inner, node, index) => {
        const d = HALF * (start + end) + HALF * (end - start) * node;
        const mass = (RULE.weights[index] ?? 0) * HALF * (end - start) * tilt(kappa, d, sample.gap);
        return { mass: inner.mass + mass, offset: inner.offset + mass * (d - half), square: inner.square + mass * d * d };
      }, acc);
    },
    { mass: 0, offset: 0, square: 0 },
  );
  return { square: sums.square / sums.mass, offset: sums.offset / sums.mass, meanMass: sums.mass / sample.width };
}

const momentsAt = (kappa: number, sample: HeldSample): Moments =>
  kappa * sample.width * (sample.width + 2 * sample.gap) <= 1 ? pairedMoments(kappa, sample) : panelledMoments(kappa, sample);

/** q's mean under e^(−κ·q) less its sample mean, as the d² part and 2g times the offset part. */
function score(kappa: number, sample: HeldSample): number {
  const moments = momentsAt(kappa, sample);
  return moments.square - sample.meanSquare + 2 * sample.gap * (moments.offset - sample.meanOffset);
}

/** The sample seen from loc at or past its largest value, scaled by `unit`: the mean of d² and the mean offset of d
 *  from the middle, the latter summed exactly as n·(m + M)/2 − Σx since 2g times it is weighed against d²'s part; none
 *  for a loc inside the data or units that leave the doubles. */
function heldSample(values: number[], loc: number, unit: number): HeldSample | null {
  const scaled = values.map((x) => x * unit);
  const [least, most] = [Math.min(...scaled), Math.max(...scaled)];
  const sample = {
    width: most - least,
    gap: loc * unit - most,
    meanSquare: scaled.reduce((sum, x) => sum + (most - x) * (most - x), 0) / scaled.length,
    meanOffset: exactSum([...scaled.map((x) => -x), ...scaled.map(() => HALF * least), ...scaled.map(() => HALF * most)]) / scaled.length,
  };
  return Object.values(sample).every(Number.isFinite) && sample.width > 0 && sample.gap >= 0 ? sample : null;
}

/** log2 κ at the first of a run of BRACKET_STEP-order steps from `start` on which the score has `sign`. */
function bracketEnd(sample: HeldSample, start: number, step: number, sign: number): number | null {
  const steps = Array.from({ length: MAX_BRACKET_STEPS }, (_, at) => start + at * step);
  return steps.find((exponent) => Math.sign(score(2 ** exponent, sample)) === sign) ?? null;
}

/** log2 of the κ at which the score turns from positive to negative, bisected between the bracket's ends. */
function rootExponent(sample: HeldSample): number | null {
  const start = -Math.log2(sample.width * (sample.width + 2 * sample.gap));
  const low = bracketEnd(sample, start, -BRACKET_STEP, 1);
  const high = bracketEnd(sample, start, BRACKET_STEP, -1);
  if (low === null || high === null) return null;
  const [, root] = Array.from({ length: BISECTIONS }).reduce<[number, number]>(
    ([below, above]) => {
      const middle = HALF * (below + above);
      return score(2 ** middle, sample) > 0 ? [middle, above] : [below, middle];
    },
    [low, high],
  );
  return root;
}

/** The peak's scale and loglik in the user's units. */
export interface HeldPeak {
  scale: number;
  loglik: number;
}

/** The loglik at κ: −n·(log width + κ·mean q + log of the density's mean mass), back in the user's units. */
function loglikAt(kappa: number, sample: HeldSample, unit: number, count: number): number {
  const meanQ = sample.meanSquare + 2 * sample.gap * (sample.meanOffset + HALF * sample.width);
  return -count * (Math.log(sample.width / unit) + kappa * meanQ + Math.log(momentsAt(kappa, sample).meanMass));
}

/** truncnorm's peak with loc held at or past an end of `values` (two or more distinct), in the user's units; null where
 *  the loglik has no peak at a finite scale or the units leave the doubles. */
export function heldTruncnormPeak(values: number[], loc: number): HeldPeak | null {
  const mirrored = loc <= Math.min(...values);
  const [data, held] = mirrored ? [values.map((x) => -x), -loc] : [values, loc];
  const unit = 2 ** -Math.round(Math.log2(Math.max(...data) - Math.min(...data)));
  const sample = Number.isFinite(unit) ? heldSample(data, held, unit) : null;
  if (sample === null || !(score(0, sample) > 0)) return null;
  const exponent = rootExponent(sample);
  if (exponent === null) return null;
  const [scale, loglik] = [Math.sqrt(HALF * 2 ** -exponent) / unit, loglikAt(2 ** exponent, sample, unit, values.length)];
  return Number.isFinite(scale) && scale > 0 && Number.isFinite(loglik) ? { scale, loglik } : null;
}
