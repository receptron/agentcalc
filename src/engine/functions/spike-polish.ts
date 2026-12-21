/**
 * The last step of DIST.FIT's t and genextreme fits. Both likelihoods rise without bound along a spike: t's with loc
 * on a value and the scale shrinking, genextreme's with the support's end closing on a value. A climb on the
 * standardised data can stop on that slope, where rounding hides its next step, or short of a peak on a narrow ridge
 * by the support's end. Each candidate is climbed again in charts centred on it, where moves finer than its own ulps
 * are resolved within the chart and a held loc is exact, until a round's charts rise no more than rounding. Between
 * rounds a free loc is carried as an unevaluated sum, and with loc held the end's gap as the end chart left it, so a
 * rise that only a point finer than its fit's doubles reaches is kept, not found again; a rise that no fit can follow
 * keeps the rounds going until they run out, and so does one lost in a conversion nothing carries. A settled point counts only with room about it,
 * where its probes keep a finite loglik: in exact arithmetic the spike climbs without end, and in doubles it stops where
 * the arithmetic runs out, with no room around it. Where its loc is not a double, the answer is the higher of the
 * peaks with loc held at the doubles about it.
 */

import { logDensity, type FamilyParameters } from "./distribution-fit-families";
import { nextAfter, twoSum } from "./double-double-math";
import { restartedSimplex } from "./minimize-math";
import { numpySum } from "./numpy-sum";
import { extremeLogDensityOfLog } from "./shaped-families";

export type SpikeFamily = "t" | "genextreme";

/** A fit whose loc is carried as the unevaluated sum fit.loc + locLow; with loc held, the gap from the nearest value to
 *  genextreme's end as the end chart left it, finer than the scale |c| (distance + gap) keeps it. */
export interface Point {
  fit: FamilyParameters;
  locLow: number;
  gap?: number;
}

/** Coordinates about a point, the loglik of the data at them, and the point they stand for. */
export interface Chart {
  start: number[];
  /** Coordinates that are logs of a positive parameter, which the edge test moves both ways. */
  logCoordinates: number[];
  loglik: (vector: readonly number[]) => number;
  pointAt: (vector: readonly number[]) => Point;
}

/** loc as a double and the rest: base + offset, offset small beside base. */
function carried(base: number, offset: number): { loc: number; locLow: number } {
  const [loc, locLow] = twoSum(base, offset);
  return { loc, locLow };
}

/** How a family's shape is charted: t's df by its log, genextreme's c as it is. */
const SHAPE_COORDINATE: Record<SpikeFamily, { to: (shape: number) => number; from: (coordinate: number) => number }> = {
  t: { to: Math.log, from: Math.exp },
  genextreme: { to: (c) => c, from: (c) => c },
};

/** A round settles once it raises the loglik by no more than this share of its size (and of one per value): rounding's reach. */
const SETTLED_SHARE = 1e-10;
/** Rounds of climbing a candidate may take to settle; in exact arithmetic a spike never does. */
const MAX_ROUNDS = 4;
/** genextreme's end must sit at least this many ulps of its distance to loc off the nearest value: a margin over the
 *  scale's rounding, inside which the fit's loglik turns on the scale's last bits rather than on the peak. */
const RESOLVED_ULPS = 1024;
/** The edge test halves and doubles each positive parameter. */
const EDGE_STEP = Math.LN2;
/** The end chart is used where the end's distance to the data or to loc is at most this share of the other. */
const END_NEAR_SHARE = 0.5;

export const sampleLoglik = (family: SpikeFamily, fit: FamilyParameters, values: readonly number[]): number =>
  numpySum(values.map((x) => logDensity(family, fit, x)));

/** The parameters on the centred data that a centred-chart vector stands for. */
const standardParameters =
  (family: SpikeFamily, held: number | null) =>
  (vector: readonly number[]): FamilyParameters => ({
    shapes: [SHAPE_COORDINATE[family].from(vector[0] ?? Number.NaN)],
    loc: held === null ? (vector[1] ?? Number.NaN) : 0,
    scale: Math.exp(vector.at(-1) ?? Number.NaN),
  });

/** The data measured from the point's loc (or the held loc, exactly) in units of its scale; the shape, loc offset and
 *  log scale ratio as coordinates, loc left out when held. */
export function centredChart(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null, locLow = 0): Chart {
  const [centre, low, unit] = [held ?? fit.loc, held === null ? locLow : 0, fit.scale];
  const units = values.map((x) => (x - centre - low) / unit);
  const shape = SHAPE_COORDINATE[family];
  const standard = standardParameters(family, held);
  const offset = values.length * Math.log(unit);
  const scaleAt = held === null ? 2 : 1;
  return {
    start: [shape.to(fit.shapes[0] ?? Number.NaN), ...(held === null ? [0] : []), 0],
    logCoordinates: family === "t" ? [0, scaleAt] : [scaleAt],
    loglik: (vector) => sampleLoglik(family, standard(vector), units) - offset,
    pointAt: (vector) => {
      const { shapes, loc, scale } = standard(vector);
      const at = held === null ? carried(centre, low + unit * loc) : { loc: held, locLow: 0 };
      return { fit: { shapes, loc: at.loc, scale: unit * scale }, locLow: at.locLow };
    },
  };
}

/** genextreme's support end beside the data: below the smallest value for c < 0, above the largest for c > 0. */
interface End {
  c: number;
  /** 1 when the end is below the data, −1 above. */
  side: number;
  /** The value nearest the end. */
  nearest: number;
  /** The gap from that value to the end. */
  gap: number;
  /** The end's distance from loc, scale / |c|. */
  toLoc: number;
}

/** The fit's end, its distances taken without forming the end itself, which rounds to loc's ulp; a carried gap stands
 *  in for the one the scale would give. */
function endOf({ shapes: [c = Number.NaN], loc, scale }: FamilyParameters, values: readonly number[], locLow: number, carriedGap?: number): End | null {
  if (!(c !== 0 && Number.isFinite(c))) return null;
  const side = c < 0 ? 1 : -1;
  const nearest = c < 0 ? values.reduce((least, x) => Math.min(least, x), Infinity) : values.reduce((most, x) => Math.max(most, x), -Infinity);
  const toLoc = carriedGap === undefined ? scale / Math.abs(c) : carriedGap + side * (loc - nearest);
  const gap = carriedGap ?? side * (nearest - loc - locLow) + toLoc;
  return gap > 0 && toLoc > 0 ? { c, side, nearest, gap, toLoc } : null;
}

/** Whether the end is near the data: its smaller distance, to the nearest value or to loc, is at most END_NEAR_SHARE of
 *  the larger. Farther off the centred chart resolves it, and near Gumbel (both distances ≈ scale / |c|) the end
 *  chart's loglik loses its digits to that difference. */
const isNearEnd = ({ gap, toLoc }: End): boolean => Math.min(gap, toLoc) <= END_NEAR_SHARE * Math.max(gap, toLoc);

/** With loc held, the end's distances to the nearest value (the gap) and to the held loc (scale / |c|) differ by the held
 *  loc's own distance into the data; the smaller is charted by its log, so neither can reach 0 or below. */
function heldEndParts(heldDistance: number, { gap, toLoc }: End) {
  const inside = heldDistance > 0;
  return (logRatio: number) => {
    const smaller = (inside ? gap : toLoc) * Math.exp(logRatio);
    return inside ? { gap: smaller, toLoc: heldDistance + smaller } : { gap: smaller - heldDistance, toLoc: smaller };
  };
}

/** genextreme charted by its end: c, the log of the gap from the nearest value to the end (loc held: of the smaller of
 *  that gap and the end's distance to the held loc), and with loc free the log scale, each relative to the fit's.
 *  t = 1 − cy is |c| (distance to that value + gap) / scale, so a gap far below the values' rounding still counts. */
export function endChart(values: readonly number[], fit: FamilyParameters, held: number | null, locLow = 0, carriedGap?: number): Chart | null {
  const end = endOf(fit, values, held === null ? locLow : 0, held === null ? undefined : carriedGap);
  if (end === null || !isNearEnd(end)) return null;
  const parts = endParts(end, fit.scale, held);
  const distances = values.map((x) => end.side * (x - end.nearest));
  return {
    start: held === null ? [end.c, 0, 0] : [end.c, 0],
    logCoordinates: held === null ? [1, 2] : [1],
    loglik: (vector) => {
      const { c, gap, scale } = parts(vector);
      if (!(Math.sign(c) === Math.sign(end.c) && gap > 0 && scale > 0)) return -Infinity;
      return numpySum(distances.map((d) => extremeLogDensityOfLog(Math.log((Math.abs(c) * (d + gap)) / scale), c) - Math.log(scale)));
    },
    pointAt: (vector) => {
      const { c, gap, scale } = parts(vector);
      const fit = { shapes: [c], loc: held ?? Number.NaN, scale };
      if (held !== null) return { fit, locLow: 0, gap };
      const at = carried(end.nearest, -end.side * gap - scale / c);
      return { fit: { ...fit, loc: at.loc }, locLow: at.locLow };
    },
  };
}

/** c, the gap and the scale an end-chart vector stands for. */
function endParts(end: End, fitScale: number, held: number | null) {
  const heldParts = held === null ? null : heldEndParts(end.side * (held - end.nearest), end);
  return (vector: readonly number[]) => {
    const [c = Number.NaN, logRatio = Number.NaN, logScale = Number.NaN] = vector;
    if (heldParts === null) return { c, gap: end.gap * Math.exp(logRatio), scale: fitScale * Math.exp(logScale) };
    const { gap, toLoc } = heldParts(logRatio);
    return { c, gap, scale: Math.abs(c) * toLoc };
  };
}

/** Where a climb from a chart's start ends, and how far it rose by the chart's own loglik. */
interface Climb {
  point: Point;
  /** The chart's loglik at its start, the point it is centred on. */
  from: number;
  rise: number;
}

/** The vector with one coordinate moved by step. */
const moved = (vector: readonly number[], at: number, step: number): number[] => vector.map((x, index) => (index === at ? x + step : x));

/** The vectors at each positive parameter halved and doubled about a vector. */
const probesAbout = (chart: Chart, vector: readonly number[]): number[][] =>
  chart.logCoordinates.flatMap((at) => [moved(vector, at, -EDGE_STEP), moved(vector, at, EDGE_STEP)]);

/** The highest point a climb from the chart's start reaches, converged or not, or a halving or doubling about it that is
 *  higher still: a simplex stalled on rounding can miss a rise those probes see, and the rounds then go on from there.
 *  Null where the loglik is not finite. */
function climbedOn(chart: Chart): Climb | null {
  const peak = restartedSimplex((vector) => -chart.loglik(vector), chart.start, undefined);
  const from = chart.loglik(chart.start);
  const best = probesAbout(chart, peak.x).reduce(
    (top, x) => {
      const loglik = chart.loglik(x);
      return loglik > top.loglik ? { x, loglik } : top;
    },
    { x: peak.x, loglik: -peak.value },
  );
  return Number.isFinite(best.loglik) ? { point: chart.pointAt(best.x), from, rise: best.loglik - from } : null;
}

/** Rounding's reach in a loglik of this size over these values. */
const roundingOf = (loglik: number, values: readonly number[]): number => SETTLED_SHARE * (Math.abs(loglik) + values.length);

const samePoint = (a: Point, b: Point): boolean =>
  a.fit.shapes[0] === b.fit.shapes[0] && a.fit.loc === b.fit.loc && a.locLow === b.locLow && a.fit.scale === b.fit.scale;

/** A round's two climbs: the centred chart's from the point, then genextreme's end chart's from where it stopped. */
interface Round {
  centred: Climb;
  ended: Climb | null;
}

/** The centred climb, then the end chart's: from the point itself, with its carried gap, where the centred climb rose no
 *  more than rounding above the point's own loglik; else from where the centred climb stopped. */
function round(family: SpikeFamily, values: readonly number[], point: Point, held: number | null): Round | null {
  const climbed = climbedOn(centredChart(family, values, point.fit, held, point.locLow));
  if (climbed === null) return null;
  const centred = fromCarried(values, point, held, climbed);
  const base = centred.rise <= roundingOf(centred.from, values) ? point : centred.point;
  const chart = family === "genextreme" ? endChart(values, base.fit, held, base.locLow, base.gap) : null;
  const ended = chart === null ? null : climbedOn(chart);
  return chart !== null && ended === null ? null : { centred, ended };
}

/** The centred climb measured from the point's own loglik: where it carries a gap, the end chart's at it, which the
 *  fit's coarser gap (all the centred chart sees) can sit below. */
function fromCarried(values: readonly number[], point: Point, held: number | null, centred: Climb): Climb {
  const chart = point.gap === undefined ? null : endChart(values, point.fit, held, point.locLow, point.gap);
  const own = chart === null ? -Infinity : chart.loglik(chart.start);
  const from = Number.isFinite(own) ? Math.max(centred.from, own) : centred.from;
  return { ...centred, from, rise: centred.from + centred.rise - from };
}

const roundPoint = ({ centred, ended }: Round): Point => (ended ?? centred).point;

/** Whether the chart's probes about its start (each positive parameter halved and doubled) are other points whose
 *  loglik is finite in the chart, and where the start is a fit (its loc a double), in the fits too: on the spike's floor
 *  the chart still resolves a gap no fit can hold. A probe that rounds back to the point, or collapses the gap, is no
 *  room either. */
const roomIn = (family: SpikeFamily, values: readonly number[], chart: Chart): boolean => {
  const centre = chart.pointAt(chart.start);
  const fitted = (probe: Point) => centre.locLow !== 0 || Number.isFinite(sampleLoglik(family, probe.fit, values));
  return probesAbout(chart, chart.start).every((x) => {
    const probe = chart.pointAt(x);
    return !samePoint(probe, centre) && Number.isFinite(chart.loglik(x)) && fitted(probe);
  });
};

/** Whether some chart has room around the fit (its loc carried past the double by locLow): the centred one loses it as
 *  the support's end nears a value. */
export function hasRoom(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null, locLow = 0): boolean {
  const ended = family === "genextreme" ? endChart(values, fit, held, locLow) : null;
  return [centredChart(family, values, fit, held, locLow), ...(ended === null ? [] : [ended])].some((chart) => roomIn(family, values, chart));
}

/** The point climbed until a round's charts rise no more than rounding, within the rounds left; else null. */
function settledPoint(family: SpikeFamily, values: readonly number[], point: Point, held: number | null, rounds: number): Point | null {
  const next = rounds === 0 ? null : round(family, values, point, held);
  if (next === null || !Number.isFinite(next.centred.from)) return null;
  const rounding = roundingOf(next.centred.from, values);
  const settled = next.centred.rise <= rounding && (next.ended?.rise ?? 0) <= rounding;
  return settled ? roundPoint(next) : settledPoint(family, values, roundPoint(next), held, rounds - 1);
}

/** A settled point as fits: where its loc is a double, the point itself with loc as held; else the peaks with loc held
 *  at each of the two doubles about it, as a fit must have one. Each starts with genextreme's end where the point has
 *  it (c times the carried loc minus the held loc added to the scale), so rounding loc cannot leave a value outside the support. */
function representable(family: SpikeFamily, values: readonly number[], { fit, locLow }: Point, held: number | null, rounds: number): HeldFit[] {
  if (locLow === 0) return [{ fit, held }];
  const [shape = Number.NaN] = fit.shapes;
  return [fit.loc, nextAfter(fit.loc, locLow)].flatMap((loc) => {
    const scale = family === "genextreme" ? fit.scale + shape * (fit.loc - loc + locLow) : fit.scale;
    const peak = scale > 0 ? settledPoint(family, values, { fit: { ...fit, loc, scale }, locLow: 0 }, loc, rounds) : null;
    return peak === null ? [] : [{ fit: peak.fit, held: loc }];
  });
}

/** A fit and the loc it was climbed with held (null for a free loc), which its room is judged about. */
interface HeldFit {
  fit: FamilyParameters;
  held: number | null;
}

/** Whether a fit puts genextreme's end (if beside the data) the margin off the nearest value; t has no end, and an end on
 *  a value is no end here: room refuses it. */
export function isResolved(family: SpikeFamily, fit: FamilyParameters, values: readonly number[]): boolean {
  const end = family === "genextreme" ? endOf(fit, values, 0) : null;
  return end === null || end.gap >= RESOLVED_ULPS * Number.EPSILON * end.toLoc;
}

/** Whether a settled point may stand for a peak: room about it, and keeps admits it at its own loglik (the carried loc's,
 *  so a climb toward a limit is refused before rounding loc can turn it into a fit). */
function isAnswerable(family: SpikeFamily, values: readonly number[], point: Point, held: number | null, keeps: Keeps): boolean {
  const chart = centredChart(family, values, point.fit, held, point.locLow);
  return hasRoom(family, values, point.fit, held, point.locLow) && keeps(point.fit, chart.loglik(chart.start));
}

/** The candidate polished: settled within MAX_ROUNDS as a point keeps admits with room around it, then as the highest
 *  fit keeps admits with room about its own loc; else null. */
export function polishedPeak(
  family: SpikeFamily,
  values: readonly number[],
  candidate: FamilyParameters,
  held: number | null,
  { candidateLow = 0, rounds = MAX_ROUNDS, keeps = () => true }: PolishOptions = {},
): FamilyParameters | null {
  const start = { fit: candidate, locLow: held === null ? candidateLow : 0 };
  const point = settledPoint(family, values, start, held, rounds);
  const fits =
    point !== null && isAnswerable(family, values, point, held, keeps)
      ? [...representable(family, values, point, held, rounds), ...asSettled(family, values, start, point, held)]
      : [];
  return (
    fits
      .map(({ fit, held: about }) => ({ fit, about, loglik: sampleLoglik(family, fit, values) }))
      .filter(({ fit, about, loglik }) => keeps(fit, loglik) && isResolved(family, fit, values) && hasRoom(family, values, fit, about))
      .reduce<{ fit: FamilyParameters; loglik: number } | null>((best, next) => (best === null || next.loglik > best.loglik ? next : best), null)?.fit ?? null
  );
}

/** The candidate itself where the climb started from it as it stands (at the held loc, or free with no remainder), settled
 *  on a double, and gained no more than rounding: such a move must not carry a fit across the margin or out of room. */
function asSettled(family: SpikeFamily, values: readonly number[], start: Point, point: Point, held: number | null): HeldFit[] {
  const climbedFromIt = held === null ? start.locLow === 0 : Object.is(start.fit.loc, held);
  const [from, to] = [sampleLoglik(family, start.fit, values), sampleLoglik(family, point.fit, values)];
  return climbedFromIt && point.locLow === 0 && from >= to - roundingOf(to, values) ? [{ fit: start.fit, held }] : [];
}

/** Which polished points may be answered, given the loglik they reach. */
type Keeps = (fit: FamilyParameters, loglik: number) => boolean;

export interface PolishOptions {
  /** The rest of a free candidate's loc below its double. */
  candidateLow?: number;
  rounds?: number;
  keeps?: Keeps;
}
