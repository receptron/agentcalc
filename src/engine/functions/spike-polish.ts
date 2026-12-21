/**
 * The last step of DIST.FIT's t and genextreme fits. Both likelihoods rise without bound along a spike: t's with loc
 * on a value and the scale shrinking, genextreme's with the support's end closing on a value. A climb on the
 * standardised data can stop on that slope, where rounding hides its next step, or short of a peak on a narrow ridge
 * by the support's end. Each candidate is climbed again in charts centred on it, where moves finer than its own ulps
 * are resolved and a held loc is exact, until a round's charts rise no more than rounding. Between rounds a free loc is
 * carried as an unevaluated sum, so a rise that only a loc finer than its double reaches is kept, not found again; a
 * rise that no fit can follow keeps the rounds going until they run out. A settled point is then answered at its loc's
 * double, and counts only where the fits about it keep a finite loglik: in exact arithmetic the spike climbs without
 * end, and in doubles it stops where the arithmetic runs out, with no room around it.
 */

import { logDensity, type FamilyParameters } from "./distribution-fit-families";
import { twoSum } from "./double-double-math";
import { restartedSimplex } from "./minimize-math";
import { numpySum } from "./numpy-sum";
import { extremeLogDensityOfLog } from "./shaped-families";

export type SpikeFamily = "t" | "genextreme";

/** A fit whose loc is carried as the unevaluated sum fit.loc + locLow. */
export interface Point {
  fit: FamilyParameters;
  locLow: number;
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

/** The fit's end, its distances taken without forming the end itself, which rounds to loc's ulp. */
function endOf({ shapes: [c = Number.NaN], loc, scale }: FamilyParameters, values: readonly number[], locLow: number): End | null {
  if (!(c !== 0 && Number.isFinite(c))) return null;
  const side = c < 0 ? 1 : -1;
  const nearest = c < 0 ? values.reduce((least, x) => Math.min(least, x), Infinity) : values.reduce((most, x) => Math.max(most, x), -Infinity);
  const toLoc = scale / Math.abs(c);
  const gap = side * (nearest - loc - locLow) + toLoc;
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
export function endChart(values: readonly number[], fit: FamilyParameters, held: number | null, locLow = 0): Chart | null {
  const end = endOf(fit, values, held === null ? locLow : 0);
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
      const at = held === null ? carried(end.nearest, -end.side * gap - scale / c) : { loc: held, locLow: 0 };
      return { fit: { shapes: [c], loc: at.loc, scale }, locLow: at.locLow };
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

/** The highest point a climb from the chart's start reaches, converged or not (a climb still rising has not settled,
 *  which the rounds see), or null where the loglik is not finite. */
function climbedOn(chart: Chart): Climb | null {
  const peak = restartedSimplex((vector) => -chart.loglik(vector), chart.start, undefined);
  const from = chart.loglik(chart.start);
  return Number.isFinite(peak.value) ? { point: chart.pointAt(peak.x), from, rise: -peak.value - from } : null;
}

/** A round's two climbs: the centred chart's from the point, then genextreme's end chart's from where it stopped. */
interface Round {
  centred: Climb;
  ended: Climb | null;
}

function round(family: SpikeFamily, values: readonly number[], { fit, locLow }: Point, held: number | null): Round | null {
  const centred = climbedOn(centredChart(family, values, fit, held, locLow));
  const chart = centred === null || family !== "genextreme" ? null : endChart(values, centred.point.fit, held, centred.point.locLow);
  const ended = chart === null ? null : climbedOn(chart);
  return centred === null || (chart !== null && ended === null) ? null : { centred, ended };
}

const roundPoint = ({ centred, ended }: Round): Point => (ended ?? centred).point;

const samePoint = (a: Point, b: Point): boolean =>
  a.fit.shapes[0] === b.fit.shapes[0] && a.fit.loc === b.fit.loc && a.locLow === b.locLow && a.fit.scale === b.fit.scale;

/** Whether the points the chart puts at each of its positive parameters halved and doubled are other points whose
 *  fits keep a finite loglik. The fits' own, not the chart's: on the spike's floor the chart still resolves a gap no
 *  fit can hold, and a probe that rounds back to the point itself has found no room either. */
const roomIn = (family: SpikeFamily, values: readonly number[], chart: Chart): boolean => {
  const centre = chart.pointAt(chart.start);
  return chart.logCoordinates.every((at) =>
    [-EDGE_STEP, EDGE_STEP].every((step) => {
      const probe = chart.pointAt(chart.start.map((x, index) => (index === at ? x + step : x)));
      return !samePoint(probe, centre) && Number.isFinite(sampleLoglik(family, probe.fit, values));
    }),
  );
};

/** Whether some chart has room around the fit: the centred one loses it as the support's end nears a value. */
export function hasRoom(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null): boolean {
  const ended = family === "genextreme" ? endChart(values, fit, held) : null;
  return [centredChart(family, values, fit, held), ...(ended === null ? [] : [ended])].some((chart) => roomIn(family, values, chart));
}

/** The point climbed until a round's charts rise no more than rounding, within the rounds left; else null. */
function settledPoint(family: SpikeFamily, values: readonly number[], point: Point, held: number | null, rounds: number): Point | null {
  const next = rounds === 0 ? null : round(family, values, point, held);
  if (next === null || !Number.isFinite(next.centred.from)) return null;
  const rounding = SETTLED_SHARE * (Math.abs(next.centred.from) + values.length);
  const settled = next.centred.rise <= rounding && (next.ended?.rise ?? 0) <= rounding;
  return settled ? roundPoint(next) : settledPoint(family, values, roundPoint(next), held, rounds - 1);
}

/** The point as a fit: its loc's double, and where that is off the carried loc, the shape and scale climbed again
 *  with loc held there, whichever is higher. The climb starts with genextreme's end where the point has it (the scale
 *  moved by c times the rest), so rounding loc cannot leave a value outside the support. */
function representable(family: SpikeFamily, values: readonly number[], { fit, locLow }: Point): FamilyParameters {
  const [shape = Number.NaN] = fit.shapes;
  const seed = family === "genextreme" ? { ...fit, scale: fit.scale + shape * locLow } : fit;
  const reclimbed = locLow === 0 || !(seed.scale > 0) ? null : climbedOn(centredChart(family, values, seed, fit.loc));
  const again = reclimbed?.point.fit;
  return again !== undefined && !(sampleLoglik(family, again, values) <= sampleLoglik(family, fit, values)) ? again : fit;
}

/** The candidate polished: settled within MAX_ROUNDS, as a fit with room around it; else null. */
export function polishedPeak(
  family: SpikeFamily,
  values: readonly number[],
  candidate: FamilyParameters,
  held: number | null,
  { candidateLow = 0, rounds = MAX_ROUNDS }: { candidateLow?: number; rounds?: number } = {},
): FamilyParameters | null {
  const point = settledPoint(family, values, { fit: candidate, locLow: held === null ? candidateLow : 0 }, held, rounds);
  const fit = point === null ? null : representable(family, values, point);
  return fit !== null && hasRoom(family, values, fit, held) ? fit : null;
}
