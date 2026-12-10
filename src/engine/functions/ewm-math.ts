/**
 * The rules of EWM, as pandas' `Series.ewm(...)` computes them with `ignore_na=False`: the decay as a
 * centre of mass (`get_center_of_mass`), and the weighted mean and the bias-corrected weighted variance
 * of each point, step by step as pandas' `ewma` and `ewmcov` take them. A missing point (null, pandas'
 * NaN) carries the answer before it and ages every weight; pandas' NaN in the answer is #N/A, and a
 * value past the largest number #NUM!.
 */

import { NA_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { holdsNumber, parseNumericString } from "../numericCoercion";
import type { CellValue } from "../types";
import { isMissing } from "./series-fill-math";
import { finiteCell } from "./series-transforms-math";

export const EWM_KINDS = ["alpha", "span", "com", "halflife"] as const;
export type EwmKind = (typeof EWM_KINDS)[number];

export const EWM_STATISTICS = ["mean", "std", "var"] as const;
type EwmStatistic = (typeof EWM_STATISTICS)[number];

export interface EwmSettings {
  decay: number;
  kind: EwmKind;
  statistic: EwmStatistic;
  adjust: boolean;
  minPeriods: number;
}

/** A point of the series: a number, or null where it is missing. */
export type EwmPoint = number | null;

const HALF = 0.5;
/** The centre of mass at which pandas' adjust=False mean takes its new weight as 1 less the old one. */
const EVEN_CENTRE_OF_MASS = 1;

/** The decay as pandas' centre of mass, #NUM! outside pandas' domain for its kind. */
export function centreOfMass(decay: number, kind: EwmKind): number | SpreadsheetError {
  if (kind === "com") return decay >= 0 ? decay : NUM_ERROR;
  if (kind === "span") return decay >= 1 ? (decay - 1) / 2 : NUM_ERROR;
  if (kind === "halflife") return decay > 0 ? 1 / (1 - Math.exp(Math.log(HALF) / decay)) - 1 : NUM_ERROR;
  return decay > 0 && decay <= 1 ? (1 - decay) / decay : NUM_ERROR;
}

/** pandas' min_periods: truncated to a whole number, and at least 1. */
export const effectiveMinPeriods = (minPeriods: number): number => Math.max(Math.trunc(minPeriods), 1);

const asNumber = (cell: CellValue): number => (typeof cell === "number" ? cell : (parseNumericString(String(cell)) ?? 0));

/** The points of a row or column of cells: a blank or #N/A missing, another error the answer, anything but a number #VALUE!. */
export function ewmPoints(cells: readonly CellValue[]): EwmPoint[] | SpreadsheetError {
  const present = cells.filter((cell) => !isMissing(cell));
  const failed = present.find((cell): cell is SpreadsheetError => isSpreadsheetErrorValue(cell));
  if (failed) return failed;
  if (!present.every(holdsNumber)) return VALUE_ERROR;
  return cells.map((cell) => (isMissing(cell) ? null : asNumber(cell)));
}

interface Weights {
  /** What every earlier weight is multiplied by at each step: 1 − alpha. */
  keep: number;
  /** The weight of a new observation: 1 with adjust, else alpha. */
  fresh: number;
  adjust: boolean;
  /** pandas' adjust=False mean at a centre of mass of 1 gives a new observation 1 less the aged old weight. */
  freshFromAged: boolean;
}

function weightsAt(com: number, adjust: boolean): Weights {
  const alpha = 1 / (1 + com);
  return { keep: 1 - alpha, fresh: adjust ? 1 : alpha, adjust, freshFromAged: !adjust && com === EVEN_CENTRE_OF_MASS };
}

interface MeanState {
  weighted: number | null;
  oldWeight: number;
  observed: number;
}

/** One step of pandas' ewma: the running weighted mean after `point`. */
function meanStep(state: MeanState, point: EwmPoint, weights: Weights): MeanState {
  const observed = state.observed + (point === null ? 0 : 1);
  if (state.weighted === null) return { ...state, weighted: point, observed };
  const aged = state.oldWeight * weights.keep;
  if (point === null) return { weighted: state.weighted, oldWeight: aged, observed };
  const fresh = weights.freshFromAged ? 1 - aged : weights.fresh;
  const weighted = state.weighted === point ? state.weighted : (aged * state.weighted + fresh * point) / (aged + fresh);
  return { weighted, oldWeight: weights.adjust ? aged + fresh : 1, observed };
}

interface VarianceState {
  mean: number | null;
  covariance: number;
  sumWeight: number;
  sumSquaredWeight: number;
  oldWeight: number;
  observed: number;
}

/** pandas' ewmcov folding an observation into the aged state: the new mean and the weighted spread about it. */
function observe(state: VarianceState, point: number, mean: number, fresh: number): VarianceState {
  const updated = state.mean === point ? mean : (state.oldWeight * mean + fresh * point) / (state.oldWeight + fresh);
  const [shift, deviation] = [mean - updated, point - updated];
  const covariance = (state.oldWeight * (state.covariance + shift * shift) + fresh * (deviation * deviation)) / (state.oldWeight + fresh);
  const oldWeight = state.oldWeight + fresh;
  return { ...state, mean: updated, covariance, sumWeight: state.sumWeight + fresh, sumSquaredWeight: state.sumSquaredWeight + fresh * fresh, oldWeight };
}

/** adjust=False rescales the weights after each observation so the newest old weight is 1. */
const rescaled = (state: VarianceState): VarianceState => ({
  ...state,
  sumWeight: state.sumWeight / state.oldWeight,
  sumSquaredWeight: state.sumSquaredWeight / (state.oldWeight * state.oldWeight),
  oldWeight: 1,
});

/** One step of pandas' ewmcov of a series with itself. */
function varianceStep(state: VarianceState, point: EwmPoint, weights: Weights): VarianceState {
  const observed = state.observed + (point === null ? 0 : 1);
  if (state.mean === null) return { ...state, mean: point, observed };
  const aged: VarianceState = {
    ...state,
    observed,
    sumWeight: state.sumWeight * weights.keep,
    sumSquaredWeight: state.sumSquaredWeight * (weights.keep * weights.keep),
    oldWeight: state.oldWeight * weights.keep,
  };
  if (point === null) return aged;
  const folded = observe(aged, point, state.mean, weights.fresh);
  return weights.adjust ? folded : rescaled(folded);
}

/** The bias-corrected variance pandas answers for a state: NaN (#N/A) where the weights leave no degrees of freedom. */
function correctedVariance(state: VarianceState): CellValue {
  const numerator = state.sumWeight * state.sumWeight;
  const denominator = numerator - state.sumSquaredWeight;
  return denominator > 0 ? (numerator / denominator) * state.covariance : NA_ERROR;
}

/** Each point's state after the steps up to it. */
function statesAlong<State>(points: readonly EwmPoint[], start: State, step: (state: State, point: EwmPoint) => State): State[] {
  return points.reduce<State[]>((states, point) => {
    states.push(step(states.at(-1) ?? start, point));
    return states;
  }, []);
}

/** The weighted mean at each point, pandas' `ewm(...).mean()`. */
function weightedMeans(points: readonly EwmPoint[], weights: Weights, minPeriods: number): CellValue[] {
  const start: MeanState = { weighted: null, oldWeight: 1, observed: 0 };
  return statesAlong(points, start, (state, point) => meanStep(state, point, weights)).map((state) =>
    state.weighted === null || state.observed < minPeriods ? NA_ERROR : state.weighted,
  );
}

/** The bias-corrected weighted variance at each point, pandas' `ewm(...).var()`. */
function weightedVariances(points: readonly EwmPoint[], weights: Weights, minPeriods: number): CellValue[] {
  const start: VarianceState = { mean: null, covariance: 0, sumWeight: 1, sumSquaredWeight: 1, oldWeight: 1, observed: 0 };
  return statesAlong(points, start, (state, point) => varianceStep(state, point, weights)).map((state) =>
    state.observed < minPeriods ? NA_ERROR : correctedVariance(state),
  );
}

const squareRoot = (cell: CellValue): CellValue => (typeof cell === "number" ? Math.sqrt(cell) : cell);

/** EWM's answer at each point, or #NUM! for a decay outside its kind's domain. */
export function exponentiallyWeighted(points: readonly EwmPoint[], settings: EwmSettings): CellValue[] | SpreadsheetError {
  const com = centreOfMass(settings.decay, settings.kind);
  if (isSpreadsheetErrorValue(com)) return com;
  const weights = weightsAt(com, settings.adjust);
  const minPeriods = effectiveMinPeriods(settings.minPeriods);
  const answers = settings.statistic === "mean" ? weightedMeans(points, weights, minPeriods) : weightedVariances(points, weights, minPeriods);
  return (settings.statistic === "std" ? answers.map(squareRoot) : answers).map(finiteCell);
}
