/**
 * DIST.FIT's fits of t, triang, pareto, genpareto, genextreme and truncnorm. pareto with loc held is
 * scipy's closed form. scipy fits the others with its generic Nelder-Mead from one rough start and stops
 * near a maximum; DIST.FIT climbs the same likelihood from several starts on the data standardised by
 * mean and standard deviation (simplex-fit-math.ts), and keeps the highest peak. Where the likelihood has
 * no maximum (genpareto's c below −1 or genextreme's above 1 let one density grow without bound), the
 * fit is #NUM!. truncnorm's a and b follow from loc and scale: the likelihood is highest with the cut at
 * the smallest and largest value, so only loc and scale are searched.
 */

import { percentileInclusive } from "./analysis-math";
import { logDensity, type FamilyParameters, type FitFamily } from "./distribution-fit-families";
import type { Box } from "./nelder-mead-math";
import { numpyMean, numpyStd, numpySum } from "./numpy-sum";
import { centralDerivatives, stepToMaximum } from "./local-peak-math";
import { simplexMaximum } from "./simplex-fit-math";

type Fitter = (values: number[], loc: number | null) => FamilyParameters | null;

/** The data as the search sees them: (x − centre) / spread. */
interface Standardised {
  values: number[];
  centre: number;
  spread: number;
}

/** The parameters, on the standardised data, that a search vector stands for, given the held loc if any. */
type Unpack = (vector: readonly number[], held: number | null, data: Standardised) => FamilyParameters;

interface Search {
  family: FitFamily;
  unpack: Unpack;
  starts: (data: Standardised, held: number | null) => number[][];
  bounds?: (held: number | null) => Box;
  /** Where the likelihood has a proper peak, given the parameters on the data searched; a climb that ends elsewhere does not count. */
  regular?: (parameters: FamilyParameters, data: Standardised, held: number | null) => boolean;
  /** Search the data as they are: an end placed on a value must not move off it in the trip back. */
  unstandardised?: boolean;
  /** The likelihood has a spike as the scale shrinks onto a value: the fit must also pass `isStrictPeak`, and a held loc is searched about itself. */
  spikes?: boolean;
}

const [LOWER_QUARTILE, MEDIAN, UPPER_QUARTILE] = [0.25, 0.5, 0.75];
const GUMBEL_SCALE = Math.sqrt(6) / Math.PI;
const EULER_GAMMA = 0.5772156649015329;
const T_START_DFS = [1, 5, 30];
/** A finite df beats the normal limit only by more than this share of its loglik; rounding stays far below. */
const T_LIMIT_MARGIN = 1e-9;
const EXTREME_START_SHAPES = [-0.5, 0, 0.5];
const PARETO_START_SHAPES = [-0.5, 0, 0.5];
const TRIANG_START_MODES = [0.05, 0.5, 0.95];
/** triang's first support reaches this share of the range past the data at each end. */
const TRIANG_MARGIN = 0.01;
/** Below genpareto's c of −1 (above genextreme's 1) the density at an end of the data is unbounded. */
const UNBOUNDED_SHAPE = 1;

function standardised(values: number[]): Standardised | null {
  const [centre, spread] = [numpyMean(values), numpyStd(values)];
  return spread > 0 ? { values: values.map((x) => (x - centre) / spread), centre, spread } : null;
}

const smallest = (values: number[]): number => values.reduce((least, x) => Math.min(least, x), Infinity);
const largest = (values: number[]): number => values.reduce((most, x) => Math.max(most, x), -Infinity);

/** The common vector: the shapes (each through `shape`), then loc (left out when held), then log scale. */
const locScaleVector =
  (shape: (coordinate: number) => number): Unpack =>
  (vector, held) => {
    const count = vector.length - (held === null ? 2 : 1);
    return { shapes: vector.slice(0, count).map(shape), loc: held ?? vector[count] ?? Number.NaN, scale: Math.exp(vector.at(-1) ?? Number.NaN) };
  };

/** A start without its loc, for a search with loc held. */
const withoutLoc = (start: number[]): number[] => [...start.slice(0, -2), start.at(-1) ?? 0];

const restored = ({ shapes, loc, scale }: FamilyParameters, { centre, spread }: Standardised): FamilyParameters => ({
  shapes,
  loc: centre + spread * loc,
  scale: spread * scale,
});

/** Whether a climb's end, in the search's standardised units, is answered. */
type Acceptance = (parameters: FamilyParameters, data: Standardised) => boolean;

/** The best of the climbs that end regular and `accepted`. */
function climbed(search: Search, data: Standardised, held: number | null, accepted: Acceptance = () => true): FamilyParameters | null {
  const { family, unpack, regular = () => true } = search;
  const likelihood = (v: number[]) => numpySum(data.values.map((u) => logDensity(family, unpack(v, held, data), u)));
  const admissible = (v: number[]) => regular(unpack(v, held, data), data, held) && accepted(unpack(v, held, data), data);
  const best = simplexMaximum(likelihood, search.starts(data, held), search.bounds?.(held), admissible);
  return best === null ? null : unpack(best, held, data);
}

/** The width of the differences the check takes, in its local coordinates: small next to a peak's own width there,
 *  wide enough that rounding in the loglik stays out of them. */
const PEAK_STEP = 1e-4;
/** A fit within this Newton step of the exact peak, in the same coordinates, is the climb's peak, its tolerance left. */
const PEAK_REACH = 1e-3;

/** A spike's climb runs the scale down to a numerical floor, many orders of magnitude below the data's spread, while a
 *  genuine peak's scale is within a few orders of it. Only a fit below this share of the spread must pass the
 *  strict-peak check, which is fallible at the edges of what differences can resolve. */
const COLLAPSE_SHARE = 1e-6;

/** Whether a fit's scale is the spike's: below `COLLAPSE_SHARE` of the interquartile range, or of the range where
 *  half or more of the values tie. */
export function isCollapsedScale(scale: number, values: number[]): boolean {
  const [low, high] = [LOWER_QUARTILE, UPPER_QUARTILE].map((k) => percentileInclusive(values, k));
  const quartileRange = typeof low === "number" && typeof high === "number" ? high - low : 0;
  const spread = quartileRange > 0 ? quartileRange : largest(values) - smallest(values);
  return scale < COLLAPSE_SHARE * spread;
}

/** The value nearest loc: the origin the check measures from, so its small moves are not lost to rounding against a
 *  large loc. */
const nearestValue = (loc: number, values: number[]): number => values.reduce((best, x) => (Math.abs(x - loc) < Math.abs(best - loc) ? x : best), Infinity);

/** A shape this close to 0 is stepped as if it were this size: shapes are unitless, and near 0 a share of the shape
 *  would be too small a move to change the loglik past its rounding. */
const SHAPE_FLOOR = 1;

/** Whether `peak`, in the data's own units, is a strict local maximum of the likelihood: its Hessian, by central
 *  differences in local coordinates (a share of each shape, loc in scales unless held, log scale), negative definite
 *  and the Newton step to the exact peak short. Measured from the held loc or the value nearest loc, so that the small
 *  moves are not lost to rounding against a large loc. The spike as the scale shrinks onto a value has no such point. */
export function isStrictPeak(family: FitFamily, peak: FamilyParameters, values: number[], held: number | null): boolean {
  const origin = held ?? nearestValue(peak.loc, values);
  const shifted = values.map((x) => x - origin);
  const count = peak.shapes.length;
  const around = (u: number[]): FamilyParameters => ({
    shapes: peak.shapes.map((shape, k) => shape + (u[k] ?? 0) * Math.max(Math.abs(shape), SHAPE_FLOOR)),
    loc: peak.loc - origin + (held === null ? (u[count] ?? 0) * peak.scale : 0),
    scale: peak.scale * Math.exp(u.at(-1) ?? 0),
  });
  const loglik = (u: number[]) => numpySum(shifted.map((x) => logDensity(family, around(u), x)));
  const step = stepToMaximum(centralDerivatives(loglik, count + (held === null ? 2 : 1), PEAK_STEP));
  return step !== null && step.every((length) => Math.abs(length) < PEAK_REACH);
}

/** The data as a held-loc search of a spike family sees them: about the held loc, which the search then holds at
 *  0, so restoring units cannot round it onto a value. */
function aboutHeld(values: number[], held: number): Standardised | null {
  const spread = numpyStd(values);
  return spread > 0 ? { values: values.map((x) => (x - held) / spread), centre: held, spread } : null;
}

function restoredClimb(search: Search, data: Standardised, held: number | null, accepted?: Acceptance): FamilyParameters | null {
  const peak = climbed(search, data, held, accepted);
  return peak === null ? null : restored(peak, data);
}

/** A spike family's fit: the best climb whose scale is not collapsed, or that `isStrictPeak`, with a held loc exactly
 *  as given. */
function spikeFit(search: Search, values: number[], data: Standardised | null, held: number | null, loc: number | null): FamilyParameters | null {
  const strict: Acceptance = (parameters, standard) => {
    const fit = { ...restored(parameters, standard), loc: loc ?? restored(parameters, standard).loc };
    return !isCollapsedScale(fit.scale, values) || isStrictPeak(search.family, fit, values, loc);
  };
  const fit = data === null ? null : restoredClimb(search, data, held, strict);
  return fit === null ? null : { ...fit, loc: loc ?? fit.loc };
}

function searched(search: Search): Fitter {
  return (values, loc) => {
    if (!(largest(values) > smallest(values))) return null;
    const data = search.unstandardised ? { values, centre: 0, spread: 1 } : standardised(values);
    if (data === null) return null;
    const held = loc === null ? null : (loc - data.centre) / data.spread;
    if (!search.spikes) return restoredClimb(search, data, held);
    // A held loc is searched about itself first; where no climb from there converges, it is searched as any held loc.
    const aboutLoc = loc === null ? null : spikeFit(search, values, aboutHeld(values, loc), 0, loc);
    return aboutLoc ?? spikeFit(search, values, data, held, loc);
  };
}

const ownShape = (coordinate: number): number => coordinate;

/** Starts given with loc, trimmed of it when loc is held. */
const locStarts =
  (starts: (data: Standardised) => number[][]) =>
  (data: Standardised, held: number | null): number[][] =>
    starts(data).map((start) => (held === null ? start : withoutLoc(start)));

/** A centre and spread that outliers do not drag: the median and half the interquartile range. */
function robustCentre({ values }: Standardised): [number, number] {
  const [low, centre, high] = [LOWER_QUARTILE, MEDIAN, UPPER_QUARTILE].map((k) => percentileInclusive(values, k));
  return typeof low === "number" && typeof centre === "number" && typeof high === "number" && high > low ? [centre, (high - low) / 2] : [0, 1];
}

/** t's starts at each df, from the mean and standard deviation and from the median and quartiles. */
function tStarts(data: Standardised): number[][] {
  const [centre, spread] = robustCentre(data);
  return T_START_DFS.flatMap((df) => [
    [Math.log(df), 0, 0],
    [Math.log(df), centre, Math.log(spread)],
  ]);
}

/** The smallest gap between two different values. */
function smallestGap(values: number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted.slice(1).reduce((least, x, at) => {
    const gap = x - (sorted[at] ?? x);
    return gap > 0 ? Math.min(least, gap) : least;
  }, Infinity);
}

/** At a scale this far below every gap between values, a value's density no longer feels the others. */
const SPIKE_SHARE = 1e-6;
const spansValues = (scale: number, values: number[]): boolean => scale >= SPIKE_SHARE * smallestGap(values);

/** The spike needs loc on a value; loc held off every value (as the search sees them) has none, and any peak counts. */
const peakCounts = (scale: number, values: number[], held: number | null): boolean => (held !== null && !values.includes(held)) || spansValues(scale, values);

/** t's likelihood has no maximum: loc on a value and the scale and df shrinking together raise it without
 *  bound. A climb that ends there has fallen into that spike; only a peak at a scale that spans values counts,
 *  unless loc is held off every value. */
const t: Search = {
  family: "t",
  unpack: locScaleVector(Math.exp),
  starts: locStarts(tStarts),
  regular: ({ scale }, { values }, held) => peakCounts(scale, values, held),
  spikes: true,
};

const sampleLoglik = (family: FitFamily, parameters: FamilyParameters, values: number[]): number =>
  numpySum(values.map((x) => logDensity(family, parameters, x)));

/** The highest loglik of t's limit as df grows, the normal: at loc (the mean when not held) and the root mean square about it. */
function normalLimit(values: number[], loc: number | null): number {
  const centre = loc ?? numpyMean(values);
  const scale = Math.sqrt(numpyMean(values.map((x) => (x - centre) ** 2)));
  return sampleLoglik("norm", { shapes: [], loc: centre, scale }, values);
}

/** As df → ∞ t's likelihood rises to the normal's; a peak no higher than that limit is the climb running
 *  toward the normal, not a peak at a finite df, and the fit is #NUM!. */
const tFit: Fitter = (values, loc) => {
  const peak = searched(t)(values, loc);
  if (peak === null) return null;
  const limit = normalLimit(values, loc);
  return sampleLoglik("t", peak, values) > limit + T_LIMIT_MARGIN * Math.abs(limit) ? peak : null;
};

/** triang's vector keeps every value inside the support: c, then the roots of the gaps from the smallest
 *  value down to the lower end (left out when loc is held) and from the largest up to the upper end. A
 *  root, not a log, so an end can reach the value itself, where triang's peak at c = 0 or 1 puts it. */
const triangUnpack: Unpack = ([c = Number.NaN, ...roots], held, { values }) => {
  const lower = held ?? smallest(values) - (roots[0] ?? Number.NaN) ** 2;
  return { shapes: [c], loc: lower, scale: largest(values) + (roots.at(-1) ?? Number.NaN) ** 2 - lower };
};

function triangStarts({ values }: Standardised, held: number | null): number[][] {
  const gap = Math.sqrt(TRIANG_MARGIN * (largest(values) - smallest(values)));
  return TRIANG_START_MODES.map((mode) => (held === null ? [mode, gap, gap] : [mode, gap]));
}

const triang: Search = {
  family: "triang",
  unpack: triangUnpack,
  starts: triangStarts,
  unstandardised: true,
  bounds: (held) => (held === null ? { lower: [0, -Infinity, -Infinity], upper: [1, Infinity, Infinity] } : { lower: [0, -Infinity], upper: [1, Infinity] }),
};

/** genextreme's starts at Gumbel's moments, one per shape. Past c of 1 the density at the upper end is unbounded;
 *  below c of −(n − 1), loc at the smallest value and the scale shrinking bring the support's lower end up to it
 *  from below and raise the likelihood without bound, as t's spike does. Only a peak at a scale that spans values
 *  counts, unless loc is held off every value. */
const genextreme: Search = {
  family: "genextreme",
  unpack: locScaleVector(ownShape),
  starts: locStarts(() => EXTREME_START_SHAPES.map((c) => [c, -EULER_GAMMA * GUMBEL_SCALE, Math.log(GUMBEL_SCALE)])),
  regular: ({ shapes: [c = Number.NaN], scale }, { values }, held) => c <= UNBOUNDED_SHAPE && peakCounts(scale, values, held),
  spikes: true,
};

/** genpareto's starts: the excesses over loc have mean scale / (1 − c) on standardised data. */
function genparetoStarts({ values }: Standardised): number[][] {
  const excess = numpyMean(values) - smallest(values);
  return PARETO_START_SHAPES.map((c) => [c, 0, Math.log(excess * (1 - c))]);
}

const genpareto: Search = {
  family: "genpareto",
  unpack: locScaleVector(ownShape),
  starts: locStarts(genparetoStarts),
  regular: ({ shapes: [c = Number.NaN] }) => c >= -UNBOUNDED_SHAPE,
};

/** truncnorm's a and b put at the smallest and largest value for the loc and scale searched. */
const truncnorm: Search = {
  family: "truncnorm",
  unpack: (vector, held, { values }) => {
    const { loc, scale } = locScaleVector(ownShape)(vector, held, { values, centre: 0, spread: 1 });
    return { shapes: [(smallest(values) - loc) / scale, (largest(values) - loc) / scale], loc, scale };
  },
  starts: locStarts(() => [[0, 0]]),
};

/** pareto.fit(floc=loc): scale the smallest value less loc, b = n / Σ log((x − loc) / scale). */
const paretoFit: Fitter = (values, loc) => {
  const origin = loc ?? 0;
  const scale = smallest(values) - origin;
  const b = values.length / numpySum(values.map((x) => Math.log((x - origin) / scale)));
  return scale > 0 ? { shapes: [b], loc: origin, scale } : null;
};

export const SHAPED_FITTERS = {
  t: tFit,
  triang: searched(triang),
  pareto: paretoFit,
  genpareto: (values, loc) => searched(genpareto)(values, loc ?? 0),
  genextreme: searched(genextreme),
  truncnorm: searched(truncnorm),
} satisfies Record<string, Fitter>;
