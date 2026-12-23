/**
 * DIST.FIT's fits of t, triang, pareto, genpareto, genextreme and truncnorm. pareto with loc held is
 * scipy's closed form. scipy fits the others with its generic Nelder-Mead from one rough start and stops
 * near a maximum; DIST.FIT climbs the same likelihood from several starts on the data standardised by
 * the mean (or, with loc held, about the held loc) and the standard deviation (simplex-fit-math.ts), and
 * keeps the highest peak. Where the likelihood has
 * no maximum (genpareto's c below −1 or genextreme's above 1 let one density grow without bound), the
 * fit is #NUM!. truncnorm's a and b follow from loc and scale: the likelihood is highest with the cut at
 * the smallest and largest value, so only loc and scale are searched; where its peak is at an infinite scale
 * (truncnorm-fit-limit-math) the fit is #NUM! too.
 */

import { percentileInclusive } from "./analysis-math";
import { twoSum } from "./double-double-math";
import { logDensity, type FamilyParameters, type FitFamily } from "./distribution-fit-families";
import type { Box } from "./nelder-mead-math";
import { numpyMean, numpyStd, numpySum } from "./numpy-sum";
import { simplexClimbs, simplexMaximum } from "./simplex-fit-math";
import { polishedPeak, sampleLoglik, type Point, type SpikeFamily } from "./spike-polish";
import { hasFiniteTruncnormPeak } from "./truncnorm-fit-limit-math";
import { heldTruncnormPeak, type HeldPeak } from "./truncnorm-held-fit-math";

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
  /** Whether the likelihood has a peak at all, judged on the data and held loc as given, before standardising rounds them. */
  exists?: (values: number[], loc: number | null) => boolean;
  /** Search the data as they are: an end placed on a value must not move off it in the trip back. */
  unstandardised?: boolean;
  /** The fit finished in the user's units, where restoring the standardised one rounds: null where it is no peak there. */
  finished?: (climb: Climbed, values: number[], loc: number | null) => FamilyParameters | null;
  /** A family whose likelihood has a spike: its candidates are polished (spike-polish.ts) and kept only as peaks that
   *  `keeps` admits, since polishing can carry a candidate into a region with no peak. */
  spike?: { family: SpikeFamily; keeps: (fit: FamilyParameters, values: number[], loc: number | null, loglik: number) => boolean };
}

const [LOWER_QUARTILE, MEDIAN, UPPER_QUARTILE] = [0.25, 0.5, 0.75];
const GUMBEL_SCALE = Math.sqrt(6) / Math.PI;
const EULER_GAMMA = 0.5772156649015329;
const T_START_DFS = [1, 5, 30];
/** A finite df beats the normal limit only by more than this share of the limit's size and of one per value; rounding
 *  stays far below. */
const T_LIMIT_MARGIN = 1e-9;
const EXTREME_START_SHAPES = [-0.5, 0, 0.5];
const PARETO_START_SHAPES = [-0.5, 0, 0.5];
const TRIANG_START_MODES = [0.05, 0.5, 0.95];
/** triang's first support reaches this share of the range past the data at each end. */
const TRIANG_MARGIN = 0.01;
/** A truncnorm fit's loglik may be off by this share per value before it is no peak: far above rounding, far below a
 *  change in AIC that could matter. */
const TRUNCNORM_LOGLIK_SHARE = 1e-6;
/** A held truncnorm's cut may miss its peak's loglik by this much per value, so that it is within as much of the
 *  uniform limit at worst: a far loc's peak beats that limit by less than a wider gap would keep. */
const HELD_LOGLIK_SHARE = 1e-9;
/** Below genpareto's c of −1 (above genextreme's 1) the density at an end of the data is unbounded. */
const UNBOUNDED_SHAPE = 1;

/** The data by their spread, about their mean or a given centre; none where the spread is 0 or overflows a double. */
function standardised(values: number[], about: number | null = null): Standardised | null {
  const [centre, spread] = [about ?? numpyMean(values), numpyStd(values)];
  return spread > 0 && Number.isFinite(spread) ? { values: values.map((x) => (x - centre) / spread), centre, spread } : null;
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

/** The climb's pieces on the standardised data: its loglik and the admissibility of a converged vector. */
function climbing(search: Search, data: Standardised, held: number | null) {
  const { family, unpack, regular = () => true } = search;
  return {
    likelihood: (v: number[]) => numpySum(data.values.map((u) => logDensity(family, unpack(v, held, data), u))),
    admissible: (v: number[]) => regular(unpack(v, held, data), data, held),
  };
}

/** The climb's peak in the user's units, with the loglik it had on the standardised data, there in the user's units too. */
interface Climbed {
  fit: FamilyParameters;
  loglik: number;
}

function climbed(search: Search, data: Standardised, held: number | null): Climbed | null {
  const { likelihood, admissible } = climbing(search, data, held);
  const best = simplexMaximum(likelihood, search.starts(data, held), search.bounds?.(held), admissible);
  if (best === null) return null;
  return { fit: restored(search.unpack(best, held, data), data), loglik: likelihood(best) - data.values.length * Math.log(data.spread) };
}

/** Every finite admissible climb, converged or not (polishing settles one still rising), in the user's units. A held
 *  loc is the standardised data's origin, so one a few ulps off a value stays off it; it comes back as given (−0 too). */
function candidates(search: Search, values: number[], loc: number | null): Point[] {
  const data = standardised(values, loc);
  if (data === null) return [];
  const held = loc === null ? null : 0;
  const { likelihood, admissible } = climbing(search, data, held);
  return simplexClimbs(likelihood, search.starts(data, held), search.bounds?.(held))
    .filter((climb) => Number.isFinite(climb.value) && admissible(climb.x))
    .map((climb) => restoredCarried(search.unpack(climb.x, held, data), data, loc));
}

/** The fit in the user's units, a free loc carried past its double, which restoring would round away. */
function restoredCarried(standard: FamilyParameters, data: Standardised, held: number | null): Point {
  const fit = restored(standard, data);
  if (held !== null) return { fit: { ...fit, loc: held }, locLow: 0 };
  const [loc, locLow] = twoSum(data.centre, data.spread * standard.loc);
  return { fit: { ...fit, loc }, locLow };
}

/** The highest peak polishing keeps of a spike family's candidates. */
function polishedClimb(search: Search, { family, keeps }: NonNullable<Search["spike"]>, values: number[], loc: number | null): FamilyParameters | null {
  const kept = candidates(search, values, loc).flatMap(({ fit, locLow }) => {
    const peak = polishedPeak(family, values, fit, loc, { candidateLow: locLow, keeps: (polished, loglik) => keeps(polished, values, loc, loglik) });
    return peak === null ? [] : [{ peak, loglik: sampleLoglik(family, peak, values) }];
  });
  return kept.reduce<(typeof kept)[number] | null>((best, next) => (best === null || next.loglik > best.loglik ? next : best), null)?.peak ?? null;
}

function searched(search: Search): Fitter {
  return (values, loc) => {
    if (!(largest(values) > smallest(values))) return null;
    if (search.exists && !search.exists(values, loc)) return null;
    if (search.spike) return polishedClimb(search, search.spike, values, loc);
    const data = search.unstandardised ? { values, centre: 0, spread: 1 } : standardised(values);
    if (data === null) return null;
    const climb = climbed(search, data, loc === null ? null : (loc - data.centre) / data.spread);
    if (climb === null) return null;
    return search.finished ? search.finished(climb, values, loc) : climb.fit;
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

/** t's likelihood has no maximum: loc on a value and the scale and df shrinking together raise it without
 *  bound. Polishing tells a climb that fell into that spike from a peak. */
const t: Search = {
  family: "t",
  unpack: locScaleVector(Math.exp),
  starts: locStarts(tStarts),
  spike: { family: "t", keeps: (_fit, values, loc, loglik) => isAboveNormalLimit(values, loc, loglik) },
};

/** The highest loglik of t's limit as df grows, the normal: at loc (the mean when not held, which no double need hold)
 *  and the root mean square about it. Deviations are taken from a value first, so data far from 0 keep the mean's rest,
 *  and scaled by the largest before squaring, so neither the variance nor 2π times it leaves the doubles. */
function normalLimit(values: number[], loc: number | null): number {
  const offsets = values.map((x) => x - (loc ?? values[0] ?? Number.NaN));
  const mean = loc === null ? numpyMean(offsets) : 0;
  const deviations = offsets.map((x) => x - mean);
  const largestDeviation = deviations.reduce((most, x) => Math.max(most, Math.abs(x)), 0);
  const logVariance = 2 * Math.log(largestDeviation) + Math.log(numpyMean(deviations.map((x) => (x / largestDeviation) ** 2)));
  return (-values.length / 2) * (Math.log(2 * Math.PI) + logVariance + 1);
}

/** As df → ∞ t's likelihood approaches the normal's, so a peak at a finite df answers only if it beats that limit (by
 *  rounding's share of it and of one per value); a lower one, even a true local peak, is #NUM!. */
function isAboveNormalLimit(values: number[], loc: number | null, loglik: number): boolean {
  const limit = normalLimit(values, loc);
  return loglik > limit + T_LIMIT_MARGIN * (Math.abs(limit) + values.length);
}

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

/** The shape below which loc and scale shrinking together toward the smallest value always raise genextreme's
 *  likelihood: each of its k copies adds −1 to the slope in log of that shrink and each other value less than −1/c,
 *  so for c below −(n − k)/k there is no peak, only the spike as the support's lower end closes on that value. */
export function spikeShape(values: number[]): number {
  const least = smallest(values);
  const copies = values.filter((x) => x === least).length;
  return -(values.length - copies) / copies;
}

/** Whether genextreme's shape c is outside the region where the likelihood rises without bound (the bound itself is
 *  kept: there it still rises, but toward a finite limit). The bound binds only where loc can shrink with the scale
 *  toward the smallest value: loc free, or held on it. */
export function isPeakShape(c: number, values: number[], held: number | null): boolean {
  const shrinksToMinimum = held === null || held === smallest(values);
  return c <= UNBOUNDED_SHAPE && (!shrinksToMinimum || c >= spikeShape(values));
}

/** genextreme's starts at Gumbel's moments, one per shape. Past c of 1 the density at the upper end is unbounded. */
const genextreme: Search = {
  family: "genextreme",
  unpack: locScaleVector(ownShape),
  starts: locStarts(() => EXTREME_START_SHAPES.map((c) => [c, -EULER_GAMMA * GUMBEL_SCALE, Math.log(GUMBEL_SCALE)])),
  regular: ({ shapes: [c = Number.NaN] }, { values }, held) => isPeakShape(c, values, held),
  spike: { family: "genextreme", keeps: ({ shapes: [c = Number.NaN] }, values, loc) => isPeakShape(c, values, loc) },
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

/** truncnorm's a and b at the smallest and largest value, by the very division the density standardises each value by, so
 *  the ends fall on those values exactly. */
const truncnormCut = (loc: number, scale: number, values: number[]): FamilyParameters => ({
  shapes: [(smallest(values) - loc) / scale, (largest(values) - loc) / scale],
  loc,
  scale,
});

const truncnormLoglik = (fit: FamilyParameters, values: number[]): number => numpySum(values.map((x) => logDensity("truncnorm", fit, x)));

/** Whether two logliks differ by no more than TRUNCNORM_LOGLIK_SHARE per value: a gap that units cannot change. */
const agrees = (loglik: number, other: number, count: number): boolean => Math.abs(loglik - other) <= TRUNCNORM_LOGLIK_SHARE * count;

/** truncnorm in the user's units, a held loc as given and the cut formed again there. It answers only where a free loc
 *  keeps the climb's loglik (a held one was searched rounded, so its own is the truer): a restore that lost the peak is
 *  no fit. */
function finishedTruncnorm({ fit, loglik }: Climbed, values: number[], held: number | null): FamilyParameters | null {
  const cut = truncnormCut(held ?? fit.loc, fit.scale, values);
  const keepsClimb = held !== null || agrees(truncnormLoglik(cut, values), loglik, values.length);
  return keepsClimb ? cut : null;
}

/** truncnorm's a and b put at the smallest and largest value for the loc and scale searched, and again in the user's units. */
const truncnorm: Search = {
  family: "truncnorm",
  unpack: (vector, held, { values }) => {
    const { loc, scale } = locScaleVector(ownShape)(vector, held, { values, centre: 0, spread: 1 });
    return truncnormCut(loc, scale, values);
  },
  finished: finishedTruncnorm,
  starts: locStarts(() => [[0, 0]]),
  exists: hasFiniteTruncnormPeak,
};

/** pareto.fit(floc=loc): scale the smallest value less loc, b = n / Σ log((x − loc) / scale). */
const paretoFit: Fitter = (values, loc) => {
  const origin = loc ?? 0;
  const scale = smallest(values) - origin;
  const b = values.length / numpySum(values.map((x) => Math.log((x - origin) / scale)));
  return scale > 0 ? { shapes: [b], loc: origin, scale } : null;
};

/** Whether the cut formed in the solver's units keeps the peak's loglik there: compared in those units, which a power of
 *  two apart are the same doubles, so the user's units cannot change the answer. */
function keepsHeldPeak(values: number[], loc: number, { scale, unit, scaledLoglik }: HeldPeak): boolean {
  const scaled = values.map((x) => x * unit);
  const loglik = truncnormLoglik(truncnormCut(loc * unit, scale * unit, scaled), scaled);
  return Math.abs(loglik - scaledLoglik) <= HELD_LOGLIK_SHARE * values.length;
}

/** truncnorm with loc held at or past an end of the data, its scale solved in one dimension (truncnorm-held-fit-math).
 *  It answers only where the cut its doubles form keeps the peak's loglik to within HELD_LOGLIK_SHARE per value; data
 *  whose spread overflows are no fit, as the standardising refuses them. */
function heldOutsideTruncnorm(values: number[], loc: number): FamilyParameters | null {
  const peak = standardised(values) === null ? null : heldTruncnormPeak(values, loc);
  return peak !== null && keepsHeldPeak(values, loc, peak) ? truncnormCut(loc, peak.scale, values) : null;
}

/** truncnorm's fit: the one-dimensional solve where loc is held at or past an end of the data, else the climb. */
const truncnormFit: Fitter = (values, loc) =>
  loc !== null && largest(values) > smallest(values) && (loc >= largest(values) || loc <= smallest(values))
    ? heldOutsideTruncnorm(values, loc)
    : searched(truncnorm)(values, loc);

export const SHAPED_FITTERS = {
  t: searched(t),
  triang: searched(triang),
  pareto: paretoFit,
  genpareto: (values, loc) => searched(genpareto)(values, loc ?? 0),
  genextreme: searched(genextreme),
  truncnorm: truncnormFit,
} satisfies Record<string, Fitter>;
