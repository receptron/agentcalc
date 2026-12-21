/**
 * The last step of DIST.FIT's t and genextreme fits. Both likelihoods rise without bound along a spike: t's with loc
 * on a value and the scale shrinking, genextreme's with the support's end closing on a value. A climb on the
 * standardised data can stop on that slope, where rounding hides its next step, or short of a peak on a narrow ridge
 * by the support's end. Each candidate is climbed again in charts centred on it, where moves finer than its own ulps
 * are resolved and a held loc is exact, until a round raises neither the fit past rounding nor a chart past what one
 * ulp of the fit moves. It counts only where the loglik stays finite on both sides of it: the spike climbs until the
 * arithmetic runs out, and a peak has room around it.
 */

import { logDensity, type FamilyParameters } from "./distribution-fit-families";
import { nextAfter } from "./double-double-math";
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
      return { shapes, loc: held ?? centre + unit * loc, scale: unit * scale };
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
  const nearest = c < 0 ? values.reduce((least, x) => Math.min(least, x), Infinity) : values.reduce((most, x) => Math.max(most, x), -Infinity);
  const toLoc = scale / Math.abs(c);
  const gap = side * (nearest - loc) + toLoc;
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
export function endChart(values: readonly number[], fit: FamilyParameters, held: number | null): Chart | null {
  const end = endOf(fit, values);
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

/** Where a climb from a chart's start ends, and how far it rose by the chart's own loglik. */
interface Climb {
  fit: FamilyParameters;
  rise: number;
}

/** The highest point a climb from the chart's start reaches, converged or not (a climb still rising has not settled,
 *  which the rounds see), or null where the loglik is not finite. */
function climbedOn(chart: Chart): Climb | null {
  const peak = restartedSimplex((vector) => -chart.loglik(vector), chart.start, undefined);
  return Number.isFinite(peak.value) ? { fit: chart.fitAt(peak.x), rise: -peak.value - chart.loglik(chart.start) } : null;
}

/** A round's two climbs: the centred chart's from the candidate, then genextreme's end chart's from where it stopped. */
interface Round {
  centred: Climb;
  ended: Climb | null;
}

function round(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null): Round | null {
  const centred = climbedOn(centredChart(family, values, fit, held));
  const chart = centred === null || family !== "genextreme" ? null : endChart(values, centred.fit, held);
  const ended = chart === null ? null : climbedOn(chart);
  return centred === null || (chart !== null && ended === null) ? null : { centred, ended };
}

const roundFit = ({ centred, ended }: Round): FamilyParameters => (ended ?? centred).fit;

/** Whether the fits the chart puts at each of its positive parameters halved and doubled keep a finite loglik. The
 *  fit's own, not the chart's: on the spike's floor the chart still resolves a gap no fit can hold. */
const roomIn = (family: SpikeFamily, values: readonly number[], chart: Chart): boolean =>
  chart.logCoordinates.every((at) =>
    [-EDGE_STEP, EDGE_STEP].every((step) => {
      const probe = chart.fitAt(chart.start.map((x, index) => (index === at ? x + step : x)));
      return Number.isFinite(sampleLoglik(family, probe, values));
    }),
  );

/** Whether some chart has room around the fit: the centred one loses it as the support's end nears a value. */
export function hasRoom(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null): boolean {
  const ended = family === "genextreme" ? endChart(values, fit, held) : null;
  return [centredChart(family, values, fit, held), ...(ended === null ? [] : [ended])].some((chart) => roomIn(family, values, chart));
}

/** The fits one ulp from the fit in each of its parameters, either way (a held loc stays). */
function neighbours(fit: FamilyParameters, held: number | null): FamilyParameters[] {
  const [shape = Number.NaN] = fit.shapes;
  return [-Infinity, Infinity].flatMap((direction) => [
    { ...fit, shapes: [nextAfter(shape, direction)] },
    { ...fit, scale: nextAfter(fit.scale, direction) },
    ...(held === null ? [{ ...fit, loc: nextAfter(fit.loc, direction) }] : []),
  ]);
}

/** The largest finite loglik change one ulp of the fit's parameters makes. */
export function resolution(family: SpikeFamily, values: readonly number[], fit: FamilyParameters, held: number | null): number {
  const at = sampleLoglik(family, fit, values);
  const changes = neighbours(fit, held).map((neighbour) => Math.abs(sampleLoglik(family, neighbour, values) - at));
  return Math.max(0, ...changes.filter(Number.isFinite));
}

/** Whether a round raised the fit by no more than rounding, and neither chart past what one ulp of the fit moves. The
 *  charts see finer than a fit can hold; a chart rising past that while the fit does not is taken as the spike's. */
function settled(family: SpikeFamily, values: readonly number[], held: number | null, from: FamilyParameters, next: Round): boolean {
  const before = sampleLoglik(family, from, values);
  const rounding = SETTLED_SHARE * (Math.abs(before) + values.length);
  const reach = Math.max(rounding, resolution(family, values, from, held));
  const rises = [next.centred.rise, next.ended?.rise ?? 0];
  return sampleLoglik(family, roundFit(next), values) - before <= rounding && rises.every((rise) => rise <= reach);
}

/** The candidate climbed until a round settles, if one does within MAX_ROUNDS at a point with room around it; else
 *  null. A round that rises in a chart but not in the fit has found the spike's region, so it also answers null. */
export function polishedPeak(
  family: SpikeFamily,
  values: readonly number[],
  candidate: FamilyParameters,
  held: number | null,
  rounds = MAX_ROUNDS,
): FamilyParameters | null {
  const next = rounds === 0 ? null : round(family, values, candidate, held);
  if (next === null) return null;
  const [before, after] = [sampleLoglik(family, candidate, values), sampleLoglik(family, roundFit(next), values)];
  if (!Number.isFinite(before)) return null;
  if (settled(family, values, held, candidate, next)) {
    const peak = after > before ? roundFit(next) : candidate;
    return hasRoom(family, values, peak, held) ? peak : null;
  }
  return after > before ? polishedPeak(family, values, roundFit(next), held, rounds - 1) : null;
}
