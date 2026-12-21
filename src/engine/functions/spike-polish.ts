/**
 * The last step of DIST.FIT's t and genextreme fits. Both likelihoods rise without bound along a spike: t's with loc
 * on a value and the scale shrinking, genextreme's with the support's end closing on a value. A climb on the
 * standardised data can stop on that slope, where rounding hides its next step, or short of a peak on a narrow ridge
 * by the support's end. Each candidate is climbed again in charts centred on it, where every move is resolved and a
 * held loc is exact, until a round no longer raises the loglik. It counts only where the loglik stays finite on both
 * sides of it: the spike climbs until the arithmetic runs out, and a peak has room around it.
 */

import { logDensity, type FamilyParameters } from "./distribution-fit-families";
import { restartedSimplex } from "./minimize-math";
import { numpySum } from "./numpy-sum";
import { extremeLogDensityOfLog } from "./shaped-families";

export type SpikeFamily = "t" | "genextreme";

/** Coordinates about a fit, the loglik of the data at them, and the fit they stand for. */
export interface Chart {
  start: number[];
  /** Coordinates that are logs of a positive parameter, which the edge test moves both ways. */
  logCoordinates: number[];
  loglik: (vector: readonly number[]) => number;
  fitAt: (vector: readonly number[]) => FamilyParameters;
}

/** How a family's shape is charted: t's df by its log, genextreme's c as it is. */
const SHAPE_COORDINATE: Record<SpikeFamily, { to: (shape: number) => number; from: (coordinate: number) => number }> = {
  t: { to: Math.log, from: Math.exp },
  genextreme: { to: (c) => c, from: (c) => c },
};

/** A round settles once it raises the loglik by no more than this share of its size (and of one per value): rounding's reach. */
const SETTLED_SHARE = 1e-10;
/** Rounds of climbing a candidate may take to settle; a spike never settles. */
const MAX_ROUNDS = 4;
/** The edge test halves and doubles each positive parameter. */
const EDGE_STEP = Math.LN2;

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

/** The data measured from the fit's loc (or the held loc, exactly) in units of its scale; the shape, loc offset and log
 *  scale ratio as coordinates, loc left out when held. */
export function centredChart(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null): Chart {
  const [centre, unit] = [held ?? fit.loc, fit.scale];
  const units = values.map((x) => (x - centre) / unit);
  const shape = SHAPE_COORDINATE[family];
  const standard = standardParameters(family, held);
  const offset = values.length * Math.log(unit);
  const scaleAt = held === null ? 2 : 1;
  return {
    start: [shape.to(fit.shapes[0] ?? Number.NaN), ...(held === null ? [0] : []), 0],
    logCoordinates: family === "t" ? [0, scaleAt] : [scaleAt],
    loglik: (vector) => sampleLoglik(family, standard(vector), units) - offset,
    fitAt: (vector) => {
      const { shapes, loc, scale } = standard(vector);
      return { shapes, loc: centre + unit * loc, scale: unit * scale };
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
function endOf({ shapes: [c = Number.NaN], loc, scale }: FamilyParameters, values: readonly number[]): End | null {
  if (!(c !== 0 && Number.isFinite(c))) return null;
  const side = c < 0 ? 1 : -1;
  const nearest = c < 0 ? Math.min(...values) : Math.max(...values);
  const toLoc = scale / Math.abs(c);
  const gap = side * (nearest - loc) + toLoc;
  return gap > 0 && toLoc > 0 ? { c, side, nearest, gap, toLoc } : null;
}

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
export function endChart(values: readonly number[], fit: FamilyParameters, held: number | null): Chart | null {
  const end = endOf(fit, values);
  if (end === null) return null;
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
    fitAt: (vector) => {
      const { c, gap, scale } = parts(vector);
      return { shapes: [c], loc: held ?? end.nearest - end.side * gap - scale / c, scale };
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

/** The highest point a climb from the chart's start reaches, converged or not (a climb still rising has not settled,
 *  which the rounds see), or null where the loglik is not finite. */
function climbedOn(chart: Chart): FamilyParameters | null {
  const peak = restartedSimplex((vector) => -chart.loglik(vector), chart.start, undefined);
  return Number.isFinite(peak.value) ? chart.fitAt(peak.x) : null;
}

/** One round: a climb in the centred chart, then for genextreme one in its end chart from there; the higher. */
function round(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null): FamilyParameters | null {
  const centred = climbedOn(centredChart(family, values, fit, held));
  if (centred === null || family !== "genextreme") return centred;
  const chart = endChart(values, centred, held);
  const ended = chart === null ? centred : climbedOn(chart);
  if (ended === null) return null;
  return sampleLoglik(family, ended, values) > sampleLoglik(family, centred, values) ? ended : centred;
}

/** Whether the chart's loglik stays finite with each of its positive parameters halved and doubled. */
const roomIn = (chart: Chart): boolean =>
  chart.logCoordinates.every((at) =>
    [-EDGE_STEP, EDGE_STEP].every((step) => Number.isFinite(chart.loglik(chart.start.map((x, index) => (index === at ? x + step : x))))),
  );

/** Whether some chart has room around the fit. Each sees the edge of the arithmetic where it resolves the fit: the
 *  centred one misses it as the support's end nears a value, the end chart as c nears 0 and the end runs off. */
export function hasRoom(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null): boolean {
  const ended = family === "genextreme" ? endChart(values, fit, held) : null;
  return [centredChart(family, values, fit, held), ...(ended === null ? [] : [ended])].some(roomIn);
}

const settles = (from: number, to: number, size: number): boolean => to - from <= SETTLED_SHARE * (Math.abs(from) + size);

/** The candidate climbed until a round settles, if it settles within MAX_ROUNDS at a point with room around it; else null. */
export function polishedPeak(
  family: SpikeFamily,
  values: readonly number[],
  candidate: FamilyParameters,
  held: number | null,
  rounds = MAX_ROUNDS,
): FamilyParameters | null {
  if (rounds === 0) return null;
  const next = round(family, values, candidate, held);
  if (next === null) return null;
  const [before, after] = [sampleLoglik(family, candidate, values), sampleLoglik(family, next, values)];
  if (!Number.isFinite(after)) return null;
  if (!settles(before, after, values.length)) return polishedPeak(family, values, next, held, rounds - 1);
  const peak = after >= before ? next : candidate;
  return hasRoom(family, values, peak, held) ? peak : null;
}
