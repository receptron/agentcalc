/**
 * GLM's rules, as statsmodels' `sm.GLM(y, X, family=…).fit()`: iteratively reweighted least squares
 * from the family's starting means, each step regressing the working response η + (y − μ)·g′(μ) with
 * weights w / (V(μ)·g′(μ)²), settled when no row's predictor moves past its share (glm-settle-math.ts).
 * A move that turns back on the one before without shrinking well below it is halved: Fisher scoring alone can swing around
 * the maximum without closing in for a link that is not the family's canonical one. A move that
 * leaves the family's means is halved too, as R's glm.fit halves it. The covariance is the inverse of XᵀWX at
 * the fit times the scale (Pearson χ² over the residual degrees of freedom for Gaussian and Gamma, 1
 * otherwise). A fit that does not settle, leaves the family's means, or has a coefficient that is not
 * identified is #NUM!, as POISSON.REG answers.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { Family } from "./glm-families";
import {
  correctionAccepted,
  correctionRounding,
  moveRises,
  positiveDefinite,
  predictorRounding,
  projectedCorrectionRounding,
  type ObservedModel,
} from "./glm-observed-math";
import type { Link, ShareTerms } from "./glm-links";
import { etasAt, identified, type LogitFit } from "./logit-math";
import { constantEntry, hatRounding, predictorSettled, settlingSize, termSize } from "./glm-settle-math";
import { inverse, type Matrix } from "./matrix-math";
import { countAverage, information, weightedRegression } from "./poisson-math";
import { countHalfDeviance, countLogTerm, countPearsonPart } from "./count-eta-terms-math";
import { headroomExponent, raisedExponent, scaledBy, scaleExponent } from "./pairScale";
import { dot } from "./projection";
import { exactDot, exactSum } from "./exact-residual-math";
import { countScores, type ScaledScores } from "./glm-count-score-math";
import { exactProductScores, exactShrunkMoves, type SlopeFactors } from "./glm-exact-score-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { SMALLEST_NORMAL } from "./survreg-scaling";
import { countRows, countsSeparate, mergedRows, type MergedRows } from "./glm-rows-math";
import {
  countsCarryFailure,
  failureOf,
  gatedFailure,
  gatedFitted,
  nullTailsOf,
  tailedPearsonPart,
  type FittedFailures,
  type GatedFailures,
  type Tails,
  tailsOf,
} from "./glm-tail-math";
import { knownFit, type RowTails } from "./glm-summary-tails-math";
import { positiveStart, signedStart, START_MARGIN_SHARE } from "./glm-positive-start-math";
import { retryCertified, zeroRetryEligible } from "./glm-zero-retry-math";

type Read<T> = T | SpreadsheetError;

const MAX_ITERATIONS = 200;
// Where μ is far above y the log link's working response is about η − 1, so IRLS lowers an η that starts too high by
// about 1 a step; a count fit without a constant can start too high by up to ln of the largest number.
const SETTLING_ITERATIONS = 100;
const COUNT_ITERATIONS = SETTLING_ITERATIONS + Math.ceil(Math.log(Number.MAX_VALUE));
// A move is halved at most this often; each halving brings it closer to where it started.
const MAX_HALVINGS = 60;
// A count fit's move from means far below their counts is about y/μ, which can pass the doubles; it is halved as often
// as a double can be, so such a move still climbs to the edge of the range.
const COUNT_HALVINGS = Math.ceil(Math.log2(Number.MAX_VALUE)) - Math.floor(Math.log2(Number.MIN_VALUE));
// A move that turns back on the one before is halved until it is at most this share of that one.
const SWING_SHARE = 0.5;
// Observed Newton steps that may polish a settled fit before its interior is established.
const MAX_POLISHING_STEPS = 20;

/** The data of a fit: the outcomes (a binomial one as a share of its trials), each one's weight
 *  (its trials; 1 for every other family), and the design's columns, the constant first. */
export interface GlmData {
  ys: number[];
  weights: number[];
  design: number[][];
  /** A binomial's failure shares from the counts, where 1 − y would lose them: under the log link only. */
  failures?: number[];
  /** A binomial's success counts beside its failure shares, the summary's exact shares read from them. */
  successes?: number[];
}

/** A family with its link; `mleScale` says the log-likelihood takes the deviance over n as its scale
 *  (statsmodels' Gaussian with the identity link) rather than the fit's own. */
export interface GlmModel {
  family: Family;
  link: Link;
  mleScale: boolean;
  /** The observed parts where the link reaches the family's edge at a finite predictor. */
  observed?: ObservedModel;
  /** Whether the log-likelihood is concave in the coefficients, so an interior stationary point is the maximum. */
  concave?: boolean;
  /** beta, or a coefficient vector near it, that is exactly the saturated fit over the user's own numbers, else
   *  null; where given, a fit the rows' interior check refuses is taken when it is. */
  saturatedNear?: (beta: readonly number[]) => number[] | null;
  /** Poisson's log link, whose IRLS weight is μ itself: formed and divided by μ, with the steps, weight shifts and
   *  start that counts near either end of the doubles need. */
  countRange?: boolean;
  /** The fitted failure share 1 − μ from η, where 1 − μ from the rounded mean loses it: the binomial's log link. */
  fittedFailure?: (eta: number) => number;
  /** A binomial share link's derivatives from η, where 1 − μ from the rounded mean loses them near 1. */
  shareTerms?: (eta: number) => ShareTerms;
  /** dμ/dη/V(μ) as factors whose exact product the score takes (Gaussian log and inverse), so a cancelling group's
   *  score is not lost to its terms' rounding. */
  slopeFactors?: SlopeFactors;
}

/** A settled fit: LOGIT's coefficients, covariance and log-likelihood, with the means and the scale. */
export interface GlmFit extends LogitFit {
  means: number[];
  /** Each row's linear predictor, which a count fit's terms read where its mean is below the normal doubles. */
  etas: number[];
  scale: number;
  /** The tails the summary reads, row by row, where the model takes fitted failure shares from η. */
  rowTails?: RowTails;
  /** The log-likelihood the fit gains over the null model, where the counts fix the maximum: formed directly, as the
   *  difference of two rounded log-likelihoods can lose it. */
  likelihoodGain?: number;
}

/** Weights divided by a common power of two when the largest is far from 1, and its exponent: a weighted system's
 *  solution does not depend on that power, and its sums then neither overflow nor underflow. */
function commonlyScaled(weights: readonly number[]): { scaled: number[]; exponent: number } {
  const exponent = scaleExponent(weights);
  return { scaled: scaledBy(weights, exponent), exponent };
}

/** Values divided by the smallest power of two that brings their largest within 2^±240, and its exponent: a system
 *  mixing blocks of far different sizes keeps the small block's digits and its inverse in range. */
function shiftedIntoRange(values: readonly number[]): { scaled: number[]; exponent: number } {
  const exponent = headroomExponent(values);
  return { scaled: scaledBy(values, exponent), exponent };
}

// Each system is solved as it stands first; only where that is #NUM! is it solved again with its weights and values
// shifted by powers of two, since any common shift can round a block far below the largest to 0.
// A count fit's weights are raised toward the top of the range wherever the shift leaves one below the normal doubles,
// and last where the shift fails, so a mean far below the largest keeps its digits and its information's inverse.
type Scaling = "none" | "shifted" | "raised";
const SCALINGS: readonly Scaling[] = ["none", "shifted"];
const COUNT_SCALINGS: readonly Scaling[] = [...SCALINGS, "raised"];

const scalingsOf = (model: GlmModel): readonly Scaling[] => (model.countRange === true ? COUNT_SCALINGS : SCALINGS);

/** The first scaling's answer that is not #NUM!, each tried only where the one before it failed. */
const firstAnswer = <T>(attempt: (scaling: Scaling) => Read<T>, scalings: readonly Scaling[] = SCALINGS): Read<T> =>
  scalings.reduce<Read<T>>((found, scaling) => (isSpreadsheetErrorValue(found) ? attempt(scaling) : found), NUM_ERROR);

/** value·g′(μ); a count fit's g′ is 1/μ, divided by so a mean near the smallest double does not make it infinite. */
const timesSlope = (model: GlmModel, value: number, mean: number): number => (model.countRange === true ? value / mean : value * model.link.slope(mean));

/** 1 / (V(μ)·g′(μ)²), a count fit's μ itself, which the reciprocal's square would pass the doubles before; under the
 *  binomial's log link μ over the fitted failure share, and under its share links their terms at η, which 1 − μ
 *  would lose. */
function weightBase({ family, link, countRange, shareTerms }: GlmModel, mean: number, fitted: number | undefined, eta: number): number {
  if (countRange === true) return mean;
  if (fitted !== undefined) return mean / fitted;
  if (shareTerms === undefined) return 1 / (family.variance(mean) * link.slope(mean) ** 2);
  const { meanSlope, scorePerTrial } = shareTerms(eta);
  return meanSlope * scorePerTrial;
}

/** A row's g′(μ) for its score: under a binomial share link from η. */
const scoreSlope = ({ link, shareTerms }: GlmModel, mean: number, eta: number): number =>
  shareTerms === undefined ? link.slope(mean) : 1 / shareTerms(eta).meanSlope;

/** The fitted failure shares at η where the model takes them from η, else null. */
const fittedFailuresAt = ({ fittedFailure }: GlmModel, design: readonly number[][], beta: readonly number[]): FittedFailures =>
  fittedFailure === undefined ? null : etasAt(design, beta).map(fittedFailure);

/** The fitted failure shares at η where the model takes them from η, else null. */
const fittedFailuresOf = ({ fittedFailure }: GlmModel, etas: readonly number[]): FittedFailures =>
  fittedFailure === undefined ? null : etas.map(fittedFailure);

/** Values as they stand, or shifted into range, with the exponent they are divided by. */
const valuesIn = (scaling: Scaling, values: readonly number[]): { scaled: number[]; exponent: number } =>
  scaling === "none" ? { scaled: [...values], exponent: 0 } : shiftedIntoRange(values);

/** The IRLS weights w / (V(μ)·g′(μ)²) at the means, divided by 2^exponent. Shifted, each 1/(V·g′²) is scaled before
 *  w, itself shifted into range, multiplies it, so neither a merged row's count nor its trials carry it past the doubles. */
function irlsWeightsIn(
  scaling: Scaling,
  model: GlmModel,
  weights: readonly number[],
  predicted: { means: readonly number[]; etas: readonly number[] },
  fitted: GatedFailures,
): { scaled: number[]; exponent: number } {
  const bases = predicted.means.map((mean, row) => weightBase(model, mean, fitted?.[row], predicted.etas[row] ?? Number.NaN));
  if (scaling === "none") return { scaled: bases.map((base, row) => (weights[row] ?? 1) * base), exponent: 0 };
  const scaledBases = commonlyScaled(bases);
  const scaledWeights = shiftedIntoRange(bases.map((_, row) => weights[row] ?? 1));
  const weighted = shiftedIntoRange(scaledBases.scaled.map((base, row) => (scaledWeights.scaled[row] ?? 1) * base));
  const raising = scaling === "raised" || (model.countRange === true && belowNormal(weighted.scaled, bases, weights));
  const raised = raising ? raisedExponent(weighted.scaled) : 0;
  const exponent = scaledBases.exponent + scaledWeights.exponent + weighted.exponent + raised;
  return { scaled: raising ? raisedProducts(bases, scaledWeights, exponent) : weighted.scaled, exponent };
}

/** Whether a weight the shift left below the normal doubles, rounded by up to its smallest step, can move the
 *  information of a column it enters by more than that information's own rounding: no common power keeps both. */
const lostInformation = (data: GlmData, shifted: readonly number[], bases: readonly number[], fisher: Matrix): boolean =>
  shifted.some(
    (value, row) =>
      belowNormal([value], [bases[row] ?? 0], [data.weights[row] ?? 1]) &&
      data.design.some((column, j) => (column[row] ?? 0) ** 2 * SMALLEST_NORMAL > Math.abs(fisher[j]?.[j] ?? 0)),
  );

/** Whether a shifted weight lies below the normal doubles where its base and weight are nonzero: it has lost bits. */
const belowNormal = (shifted: readonly number[], bases: readonly number[], weights: readonly number[]): boolean =>
  shifted.some((value, row) => Math.abs(value) < SMALLEST_NORMAL && (bases[row] ?? 0) !== 0 && (weights[row] ?? 1) !== 0);

/** Each base times its shifted weight, divided by 2^exponent: the base scaled once, by the whole power less the
 *  weight's own, so a mean the shifts toward the smallest double would round keeps its digits once raised. */
const raisedProducts = (bases: readonly number[], weights: { scaled: number[]; exponent: number }, exponent: number): number[] =>
  bases.map((base, row) => {
    const weight = weights.scaled[row] ?? 1;
    const weightPower = weight > 0 && Number.isFinite(weight) ? Math.floor(Math.log2(weight)) : 0;
    return timesPowerOfTwo(base, weightPower + weights.exponent - exponent) * timesPowerOfTwo(weight, -weightPower);
  });

/** The inverse of a system formed from weights divided by 2^exponent, multiplied back; #NUM! when it is singular. */
function unscaledInverse(system: Matrix, exponent: number): Read<Matrix> {
  const unscaled = inverse(system);
  return isSpreadsheetErrorValue(unscaled) ? NUM_ERROR : unscaled.map((row) => scaledBy(row, exponent));
}

/** The means at η, or #NUM! when one leaves the family's range. */
function meansOf({ family, link, countRange }: GlmModel, etas: readonly number[]): Read<number[]> {
  const means = etas.map(link.mean);
  return means.every(countRange === true ? countMean : family.validMean) ? means : NUM_ERROR;
}

/** A count fit's mean e^η, which may round to 0 below the doubles at a finite η: such a row adds nothing to the
 *  information, so a coefficient only it would fix is refused as not identified. */
const countMean = (mean: number): boolean => mean >= 0 && Number.isFinite(mean);

/** One IRLS step from the starting means' predictor η: the weighted regression of the working response. */
function irlsStep(data: GlmData, model: GlmModel, etas: readonly number[]): Read<number[]> {
  const means = meansOf(model, etas);
  if (isSpreadsheetErrorValue(means)) return means;
  const working = etas.map((eta, row) => eta + timesSlope(model, (data.ys[row] ?? 0) - (means[row] ?? 0), means[row] ?? 0));
  // The solution is linear in the working response, so a power of two taken out of it is multiplied back.
  return firstAnswer((scaling) => {
    const response = valuesIn(scaling, working);
    const beta = weightedRegression(
      data.design,
      irlsWeightsIn(scaling, model, data.weights, { means, etas }, gatedFitted(data, fittedFailuresOf(model, etas))).scaled,
      response.scaled,
    );
    return isSpreadsheetErrorValue(beta) ? beta : scaledBy(beta, -response.exponent);
  }, scalingsOf(model));
}

/** Each row's size Σ|x·β| at the coefficients. */
const rowSizes = (data: GlmData, coefficients: readonly number[]): number[] =>
  data.ys.map((_, row) =>
    termSize(
      data.design.map((column) => column[row] ?? 0),
      coefficients,
    ),
  );

/** One IRLS step from beta, solved for its increment from exactly summed scores, and the rounding each row's move
 *  carries from the working residuals and predictors it was solved from. */
function irlsStepFrom(data: GlmData, model: GlmModel, beta: readonly number[]): Read<{ target: number[]; rounding: (row: number) => number }> {
  const means = meansOf(model, etasAt(data.design, beta));
  if (isSpreadsheetErrorValue(means)) return means;
  return firstAnswer((scaling) => irlsStepIn(scaling, data, model, beta, means), scalingsOf(model));
}

/** irlsStepFrom's step at its means under one scaling, or #NUM! where that system is singular or overflows. */
function irlsStepIn(
  scaling: Scaling,
  data: GlmData,
  model: GlmModel,
  beta: readonly number[],
  means: readonly number[],
): Read<{ target: number[]; rounding: (row: number) => number }> {
  const etas = etasAt(data.design, beta);
  const weighted = irlsWeightsIn(scaling, model, data.weights, { means, etas }, gatedFitted(data, fittedFailuresOf(model, etas)));
  const weights = weighted.scaled;
  // The working residual is formed before its weight, which alone can pass the doubles' range.
  const residuals = means.map((mean, row) => timesSlope(model, (data.ys[row] ?? 0) - mean, mean));
  const covariance = inverse(information(data.design, weights));
  if (isSpreadsheetErrorValue(covariance)) return NUM_ERROR;
  // Weights and covariance carry reciprocal powers of two, so the move and its rounding are those of the unscaled ones.
  const scores = scoresIn(scaling, data, model, { weights, exponent: weighted.exponent }, beta, means);
  const move = model.countRange === true || model.slopeFactors !== undefined ? movesOf(covariance, scores) : covariance.map((line) => dot(line, scores.scaled));
  if (!move.every(Number.isFinite)) return NUM_ERROR;
  const sizes = rowSizes(data, beta);
  const deviations = residuals.map((residual, row) => Math.abs(residual) + settlingSize(sizes[row] ?? Number.NaN, model.link.carriesUnits));
  // Only an identity predictor can sit at 0 with no settling room; under every other link a row's room is at least
  // its share of 1 or of a predictor that cannot vanish, and an allowance there reads a steady escape as rounding.
  const rounding = (row: number): number => (model.link.reachesZeroMean ? hatRounding(data.design, covariance, weights, deviations, row) : 0);
  return { target: beta.map((value, j) => value + (move[j] ?? 0)), rounding };
}

/** The step's scores: a count fit's and a Gaussian log or inverse fit's exactly, each with its own power of two. */
function scoresIn(
  scaling: Scaling,
  data: GlmData,
  model: GlmModel,
  weighted: { weights: readonly number[]; exponent: number },
  beta: readonly number[],
  means: readonly number[],
): ScaledScores {
  if (model.countRange === true) return countScores(data, means, weighted.exponent);
  if (model.slopeFactors !== undefined) return exactProductScores(data, means, model.slopeFactors, weighted.exponent);
  return plainScores(splitScores(data, model, weighted.weights, beta, means, valuesIn(scaling, [...data.ys, ...means])));
}

// Above this mean a share's upper tail 1 − μ is the smaller, and the one rounding would lose.
const HALF = 0.5;

/** A row's score w·g′·(y − μ) as two terms summed exactly later: the outcome and fitted terms apart, so a mean far
 *  below the outcome is not lost to y − μ's rounding; above ½ a share's residual from its upper tail instead. */
function rowScoreTerms(slope: number, outcome: number, mean: number, tail: { fitted: number; observed: number } | null): [number, number] {
  return tail !== null && mean > HALF ? [slope * (tail.fitted - tail.observed), 0] : [slope * outcome, -slope * mean];
}

const plainScores = (scores: number[]): ScaledScores => ({ scaled: scores, exponents: scores.map(() => 0) });

// The power of two a fit's move past the doubles is brought within, its direction kept: halving goes on from it.
const LARGEST_MOVE_POWER = 1022;

/** Σ covariance·score per coefficient, each term scaled by its score's power after the product; where that passes the
 *  doubles, each move is summed exactly and rounded once, all shrunk by one power of two if the largest would pass
 *  them, so halving can still bring it back inside and no smaller move is lost to the shrink. */
function movesOf(covariance: readonly (readonly number[])[], scores: ScaledScores): number[] {
  const powerOf = (column: number): number => scores.exponents[column] ?? 0;
  const termsOf = (line: readonly number[]): number[] => line.map((entry, column) => entry * (scores.scaled[column] ?? 0));
  const moves = covariance.map((line) => termsOf(line).reduce((total, term, column) => total + timesPowerOfTwo(term, powerOf(column)), 0));
  if (moves.every(Number.isFinite) || !covariance.flat().every(Number.isFinite)) return moves;
  return exactShrunkMoves(covariance, scores, LARGEST_MOVE_POWER);
}

/** Σ x·w·g′(μ)·(y − μ) per column, with the outcome and fitted terms summed exactly apart: y − μ rounded first loses
 *  a mean far below the outcomes, whose own terms then decide the score. Outcomes and means share one power of two,
 *  restored after the sum, so terms that cancel are not lost to an overflow first. */
function splitScores(
  data: GlmData,
  model: GlmModel,
  weights: readonly number[],
  beta: readonly number[],
  means: readonly number[],
  values: { scaled: number[]; exponent: number },
): number[] {
  const rows = data.ys.length;
  const etas = etasAt(data.design, beta);
  const slopes = means.map((mean, row) => (weights[row] ?? 0) * scoreSlope(model, mean, etas[row] ?? Number.NaN));
  const upperTail = model.fittedFailure ?? model.link.upperTail;
  // Above ½ a share's residual is 1 − μ, formed from η, less its failure share, which 1 − y keeps there unless the
  // counts give it.
  const tails = upperTail === undefined || values.exponent !== 0 ? null : etas.map(upperTail);
  const pairs = data.ys.map((_, row) =>
    rowScoreTerms(
      slopes[row] ?? 0,
      values.scaled[row] ?? 0,
      values.scaled[rows + row] ?? 0,
      tails === null || (model.fittedFailure !== undefined && !countsCarryFailure(data, row))
        ? null
        : { fitted: tails[row] ?? Number.NaN, observed: failureOf(data, row) },
    ),
  );
  const terms = [...pairs.map(([first]) => first), ...pairs.map(([, second]) => second)];
  return scaledBy(
    data.design.map((column) => exactDot([...column, ...column], terms)),
    -values.exponent,
  );
}

/** Whether a move turns back on the one before it without shrinking to at most SWING_SHARE of it: Fisher scoring
 *  swinging around the maximum rather than closing in on it. Both are the predictors' moves, which do not depend on
 *  the columns' units as coefficient steps do. */
function swings(move: readonly number[], previous: readonly number[] | null, counts: readonly number[]): boolean {
  if (previous === null || countedDot(move, previous, counts) >= 0) return false;
  return countedDot(move, move, counts) > SWING_SHARE ** 2 * countedDot(previous, previous, counts);
}

/** Σ count·left·right over merged rows: the dot product over the rows they stand for. */
const countedDot = (left: readonly number[], right: readonly number[], counts: readonly number[]): number =>
  left.reduce((total, value, row) => total + (counts[row] ?? 1) * value * (right[row] ?? 0), 0);

/** Each row's predictor move from one set of coefficients to another. */
const predictorMoves = (data: GlmData, from: readonly number[], to: readonly number[]): number[] =>
  etasAt(
    data.design,
    to.map((value, j) => value - (from[j] ?? 0)),
  );

/** The move from `from` toward `target`, halved while it swings or is not `inside`, at most `halvings` times; null
 *  when it still does. */
function dampedMove(
  data: MergedRows,
  inside: (beta: readonly number[]) => boolean,
  from: readonly number[],
  target: number[],
  previous: readonly number[] | null,
  halvings: number,
): number[] | null {
  if (inside(target) && !swings(predictorMoves(data, from, target), previous, data.counts)) return target;
  if (halvings === 0) return null;
  const halfway = target.map((value, j) => (value + (from[j] ?? 0)) / 2);
  return dampedMove(data, inside, from, halfway, previous, halvings - 1);
}

/** IRLS from beta until a step settles, at most `remaining` more; #NUM! when it does not settle (unless the observed
 *  correction is to decide), or a
 *  move no halving keeps within the family's means and out of a swing. */
function irlsFrom(data: MergedRows, model: GlmModel, beta: number[], previous: number[] | null, remaining: number): Read<number[]> {
  // Where the observed correction decides, Fisher scoring's last step is still a candidate for it to polish.
  if (remaining === 0) return model.observed === undefined ? NUM_ERROR : beta;
  const step = irlsStepFrom(data, model, beta);
  if (isSpreadsheetErrorValue(step)) return step;
  const target = step.target;
  const settledHere = predictorSettled(predictorMoves(data, beta, target), rowSizes(data, target), model.link.carriesUnits, step.rounding);
  if (settledHere && meansInside(data, model, target)) return target;
  const next = dampedMove(data, (point) => meansInside(data, model, point), beta, target, previous, halvingsOf(model));
  // As at the iteration limit, a fit whose halvings run out beside the edge is the observed correction's to decide.
  if (next === null) return model.observed === undefined ? NUM_ERROR : beta;
  return irlsFrom(data, model, next, predictorMoves(data, beta, next), remaining - 1);
}

/** Whether every mean at beta is inside the family's range. */
const meansInside = (data: GlmData, model: GlmModel, beta: readonly number[]): boolean => !isSpreadsheetErrorValue(meansOf(model, etasAt(data.design, beta)));

/** The constant-only fit at the average, through whichever column is the constant; null without one. */
function constantFit(data: GlmData, model: GlmModel, average: number): number[] | null {
  const constant = constantEntry(data.design);
  return constant === null ? null : data.design.map((_, j) => (j === constant.column ? model.link.link(average) / constant.entry : 0));
}

/** Whether every mean at beta is inside the range by more than a share of the largest row's terms. */
function clearlyInside(data: GlmData, model: GlmModel, beta: readonly number[]): boolean {
  const margin = START_MARGIN_SHARE * rowSizes(data, beta).reduce((largest, size) => Math.max(largest, size), 0);
  const means = etasAt(data.design, beta).map(model.link.mean);
  return means.every((mean) => model.family.validMean(mean - margin) && model.family.validMean(mean + margin));
}

/** The columns' weighted least-squares fit to the constant predictor at the average, each column solved in units of
 *  its largest entry so the solve, and with it the start, is the same in any units. */
function projection(data: GlmData, model: GlmModel, average: number): number[] | null {
  const largest = data.design.map((column) => column.reduce((most, entry) => Math.max(most, Math.abs(entry)), 0));
  const normalized = data.design.map((column, j) => column.map((entry) => entry / (largest[j] || 1)));
  const solved = weightedRegression(
    normalized,
    data.weights,
    data.ys.map(() => model.link.link(average)),
  );
  return isSpreadsheetErrorValue(solved) ? null : solved.map((coefficient, j) => coefficient / (largest[j] || 1));
}

// A positive start's largest mean in a range bounded by 1; an unbounded one starts at the outcomes' average.
const BOUNDED_START_MEAN = 0.5;
/** The point the first step is halved toward, and which points on the way count as inside: the constant-only fit, or
 *  without a constant column and for a concave log-likelihood (where an interior stationary point is the maximum),
 *  the projection, or where it is not clearly inside the largest-margin point with every mean positive, whose path
 *  admits only points clearly inside. */
function startAnchor(data: MergedRows, model: GlmModel, average: number): { point: number[]; inside: (beta: readonly number[]) => boolean } | null {
  const constant = constantFit(data, model, average);
  if (constant !== null) return { point: constant, inside: (beta) => meansInside(data, model, beta) };
  // Every count fit's coefficients of 0 are inside: means of 1.
  if (model.countRange === true) return { point: data.design.map(() => 0), inside: (beta) => meansInside(data, model, beta) };
  if (model.concave !== true) return null;
  const inside = (beta: readonly number[]): boolean => clearlyInside(data, model, beta);
  const projected = projection(data, model, average);
  if (projected !== null && inside(projected)) return { point: projected, inside };
  // A projection on the edge says nothing of the maximum: any point with every mean positive is a start inside.
  const largestMean = model.family.validMean(1) ? average : BOUNDED_START_MEAN;
  const quick = signedStart(data.design, largestMean);
  const positive = quick !== null && inside(quick) ? quick : positiveStart(data.design, largestMean);
  return positive === null ? null : { point: positive, inside };
}

const iterationsOf = (model: GlmModel): number => (model.countRange === true ? COUNT_ITERATIONS : MAX_ITERATIONS);
const halvingsOf = (model: GlmModel): number => (model.countRange === true ? COUNT_HALVINGS : MAX_HALVINGS);

/** The rows IRLS works on past the starting means: repeated design rows merged, since every step is a function of the
 *  rows' means, which they share; a count fit's whatever their counts, its score kept from each column's exact Σx·w·y,
 *  since a merged count rounds away a far smaller one beside it. */
const fittedRows = (data: GlmData, model: GlmModel): MergedRows =>
  model.countRange === true ? countRows(data.ys, data.weights, data.design) : mergedRows(data.ys, data.weights, data.design, data.failures);

/** IRLS from the starting means. A first step that leaves the range (an intercept of exactly 0 under the identity
 *  link) is halved back toward the constant-only fit, or its projection on the columns, where that is inside it. */
function irls(data: GlmData, model: GlmModel, starts: readonly number[], average: number): Read<number[]> {
  if (model.countRange === true && data.design.some((column) => countsSeparate(data.ys, data.weights, column))) return NUM_ERROR;
  const first = irlsStep(data, model, starts.map(model.link.link));
  if (isSpreadsheetErrorValue(first)) return first;
  const merged = fittedRows(data, model);
  if (meansInside(merged, model, first)) return irlsFrom(merged, model, first, null, iterationsOf(model));
  const anchor = startAnchor(merged, model, average);
  const moved = anchor !== null && anchor.inside(anchor.point) ? dampedMove(merged, anchor.inside, anchor.point, first, null, halvingsOf(model)) : null;
  return moved === null ? NUM_ERROR : irlsFrom(merged, model, moved, null, iterationsOf(model));
}

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The outcomes' common value where they share one, which a weighted mean of rounded sums need not give back; else
 *  their weighted mean. */
const sharedOrAverage = (data: GlmData): number => (data.ys.every((y) => y === data.ys[0]) ? (data.ys[0] ?? Number.NaN) : weightedAverage(data));

/** The outcomes' mean, each weighted by its trials. */
const weightedAverage = ({ ys, weights }: GlmData): number => sum(ys.map((y, row) => y * (weights[row] ?? 1))) / sum(weights);

/** The outcomes' average a fit starts from; a count fit's, whose weights are 1, without its sum passing the doubles. */
const averageOf = (model: GlmModel, data: GlmData): number => (model.countRange === true ? countAverage(data.ys) : weightedAverage(data));

/** A row's linear predictor where the caller has it, else the mean's logarithm (a count fit's terms read it only where
 *  the mean is below the normal doubles). */
const etaAt = (etas: readonly number[] | undefined, means: readonly number[], row: number): number => etas?.[row] ?? Math.log(means[row] ?? 1);

/** Pearson's χ²: Σ w (y − μ)² / V(μ); with fitted failure shares a share's residual and variance from both tails. */
function pearsonChiSquare(
  { family, countRange }: GlmModel,
  data: GlmData,
  means: readonly number[],
  rowTails: RowTails | null,
  etas?: readonly number[],
): number {
  const part = (y: number, row: number): number => {
    const [mean, weight] = [means[row] ?? 1, data.weights[row] ?? 1];
    if (countRange === true) return countPearsonPart(y, mean, etaAt(etas, means, row));
    const tails = rowTails?.[row];
    return tails === undefined ? (weight * (y - mean) ** 2) / family.variance(mean) : weight * tailedPearsonPart(y, mean, tails);
  };
  return sum(data.ys.map(part));
}

/** A row's deviance; a count fit's from its η, a share's from both tails where the summary has fitted failure shares. */
function rowDeviance(
  { family, countRange }: GlmModel,
  data: GlmData,
  means: readonly number[],
  rowTails: RowTails | null,
  etas: readonly number[] | undefined,
  row: number,
): number {
  const [y, mean] = [data.ys[row] ?? 0, means[row] ?? 1];
  if (countRange === true) return 2 * countHalfDeviance(y, mean, etaAt(etas, means, row));
  return family.deviance(y, mean, data.weights[row] ?? 1, rowTails?.[row]);
}

const totalDeviance = (model: GlmModel, data: GlmData, means: readonly number[], rowTails: RowTails | null, etas?: readonly number[]): number =>
  sum(data.ys.map((_, row) => rowDeviance(model, data, means, rowTails, etas, row)));

/** The scale the standard errors take: Pearson's χ² over the residual degrees of freedom, or 1;
 *  none left leaves it undefined (NaN), never χ²/0's Infinity, which would make every z 0. */
function scaleOf(model: GlmModel, data: GlmData, means: readonly number[], df: number): number {
  if (!model.family.estimatesScale) return 1;
  return df > 0 ? pearsonChiSquare(model, data, means, null) / df : Number.NaN;
}

/** Σ of each observation's log-likelihood at the means, at the scale statsmodels' llf takes. */
function logLikelihood(model: GlmModel, data: GlmData, means: readonly number[], rowTails: RowTails | null, scale: number, etas: readonly number[]): number {
  if (model.countRange === true) return sum(data.ys.map((y, row) => countLogTerm(y, means[row] ?? 1, etas[row] ?? 0)));
  const llfScale = model.mleScale ? totalDeviance(model, data, means, rowTails) / data.ys.length : scale;
  return sum(data.ys.map((y, row) => model.family.logLikelihood(y, means[row] ?? 1, data.weights[row] ?? 1, llfScale, rowTails?.[row])));
}

/** The covariance scale·(XᵀWX)⁻¹ at the fit, divided by an even power of two it keeps as its exponent, or #NUM! when a
 *  coefficient is not identified. */
function covarianceAt(
  model: GlmModel,
  data: GlmData,
  predicted: { means: readonly number[]; etas: readonly number[] },
  fitted: FittedFailures,
  scale: number,
): Read<{ covariance: Matrix; covarianceExponent: number }> {
  const { means } = predicted;
  const solved = firstAnswer((scaling) => {
    const { scaled, exponent } = irlsWeightsIn(scaling, model, data.weights, predicted, gatedFitted(data, fitted));
    const fisher = information(data.design, scaled);
    // An inverse from a count fit's information that lost digits would understate an error rather than fail.
    if (model.countRange === true && scaling !== "none" && lostInformation(data, scaled, means, fisher)) return NUM_ERROR;
    const unscaled = inverse(fisher);
    return isSpreadsheetErrorValue(unscaled) || !unscaled.flat().every(Number.isFinite) ? NUM_ERROR : { fisher, unscaled, exponent };
  }, scalingsOf(model));
  if (isSpreadsheetErrorValue(solved) || !identified(solved.fisher, solved.unscaled)) return NUM_ERROR;
  const { unscaled, exponent } = solved;
  // The dispersion's and the weights' powers stay apart from the entries, so an error is restored after its root.
  const dispersion = commonlyScaled([scale]);
  const factor = dispersion.scaled[0] ?? Number.NaN;
  return { covariance: unscaled.map((row) => row.map((value) => value * factor)), covarianceExponent: dispersion.exponent - exponent };
}

/** The observed Newton step at beta, in coefficients, and whether the fit there is accepted as interior; a null step
 *  where the observed curvature is not positive definite. */
function observedCheck(data: GlmData, model: GlmModel, observed: ObservedModel, beta: readonly number[]): { accepted: boolean; step: number[] | null } {
  const etas = etasAt(data.design, beta);
  const terms = etas.map((eta, row) => observed.terms(data.ys[row] ?? 0, eta, model.link.mean(eta), data.weights[row] ?? 1, gatedFailure(data, row)));
  const solved = firstAnswer((scaling) => {
    const { scaled, exponent } = valuesIn(
      scaling,
      terms.map((term) => term.curvature),
    );
    const curvature = information(data.design, scaled);
    const covariance = unscaledInverse(curvature, exponent);
    return isSpreadsheetErrorValue(covariance) || !covariance.flat().every(Number.isFinite) ? NUM_ERROR : { curvature, covariance };
  });
  if (isSpreadsheetErrorValue(solved) || !positiveDefinite(solved.curvature)) return { accepted: false, step: null };
  const { covariance } = solved;
  const rowScores = terms.map((term) => term.score);
  const scores = data.design.map((column) => exactDot(column, rowScores));
  const step = covariance.map((row) => dot(row, scores));
  const corrections = etasAt(data.design, step);
  const correctionErrors = correctionRounding(data.design, covariance, rowScores);
  const rows = etas.map((eta, row) => {
    const ownRounding = predictorRounding(
      data.design.map((column) => column[row] ?? 0),
      beta,
    );
    return {
      coordinate: observed.coordinate(eta, model.link.mean(eta)),
      correction: corrections[row] ?? Number.NaN,
      rounding: ownRounding + (correctionErrors[row] ?? Number.NaN),
      tighterRounding: () => ownRounding + projectedCorrectionRounding(data.design, covariance, rowScores, row),
    };
  });
  return { accepted: correctionAccepted(rows, observed.edgeDistance), step };
}

/** The log-likelihood gain of moving beta along step, row by row from each predictor's move, summed exactly. */
function likelihoodGain(data: GlmData, model: GlmModel, observed: ObservedModel, beta: readonly number[], step: readonly number[]): number {
  const moves = etasAt(data.design, step);
  const gains = etasAt(data.design, beta).map((eta, row) =>
    observed.gain(data.ys[row] ?? 0, { eta, mean: model.link.mean(eta) }, moves[row] ?? Number.NaN, data.weights[row] ?? 1, gatedFailure(data, row)),
  );
  return exactSum(gains);
}

/** The observed score along `step` at `candidate`: the likelihood's slope at the end of the move. */
function endSlope(data: GlmData, model: GlmModel, observed: ObservedModel, candidate: readonly number[], step: readonly number[]): number {
  const moves = etasAt(data.design, step);
  const etas = etasAt(data.design, candidate);
  const scoreOf = (eta: number, row: number): number =>
    observed.terms(data.ys[row] ?? 0, eta, model.link.mean(eta), data.weights[row] ?? 1, gatedFailure(data, row)).score;
  return sum(etas.map((eta, row) => scoreOf(eta, row) * (moves[row] ?? 0)));
}

/** beta moved along step, halved until its means are inside the range and the likelihood rises along the whole move;
 *  null when no halving does. */
function improvingMove(
  data: GlmData,
  model: GlmModel,
  observed: ObservedModel,
  beta: readonly number[],
  step: readonly number[],
  halvings: number,
): number[] | null {
  const here = meansOf(model, etasAt(data.design, beta));
  const candidate = beta.map((value, j) => value + (step[j] ?? 0));
  const means = meansOf(model, etasAt(data.design, candidate));
  const inside = !isSpreadsheetErrorValue(here) && !isSpreadsheetErrorValue(means);
  if (inside && moveRises(observed.concave, endSlope(data, model, observed, candidate, step), likelihoodGain(data, model, observed, beta, step)))
    return candidate;
  return halvings === 0
    ? null
    : improvingMove(
        data,
        model,
        observed,
        beta,
        step.map((value) => value / 2),
        halvings - 1,
      );
}

/** beta once the observed Newton correction accepts it as interior, polishing at most `remaining` steps; #NUM! when it
 *  cannot be established that the maximum is inside the range. */
function interiorFit(data: GlmData, model: GlmModel, beta: number[], remaining: number): Read<number[]> {
  const { observed } = model;
  if (observed === undefined) return beta;
  const { accepted, step } = observedCheck(data, model, observed, beta);
  // An accepted fit's correction is within a small share of its room, so one more full step settles it to rounding.
  if (accepted) return (step === null ? null : improvingMove(data, model, observed, beta, step, 0)) ?? beta;
  if (step === null || remaining === 0) return saturatedInterior(model, beta);
  const next = improvingMove(data, model, observed, beta, step, MAX_HALVINGS);
  return next === null ? saturatedInterior(model, beta) : interiorFit(data, model, next, remaining - 1);
}

/** The exactly saturated fit near beta where the rows' own check could not accept beta, else #NUM!: repeated rows'
 *  large scores can cancel exactly while their rounding bound does not, and a fit matching every group's share has
 *  the largest likelihood any fit can, inside the range when every share is. */
const saturatedInterior = (model: GlmModel, beta: number[]): Read<number[]> => model.saturatedNear?.(beta) ?? NUM_ERROR;

/** A count fit's exact answer where every count is equal and a column is constant: each mean is that count, which
 *  IRLS reaches only to its rounding, and with counts large enough that rounding is many standard errors. */
const equalCountsFit = (data: GlmData, model: GlmModel): number[] | null =>
  model.countRange === true && data.ys.every((y) => y === data.ys[0]) ? constantFit(data, model, data.ys[0] ?? Number.NaN) : null;

/** What the summary reads at a fit: its means and tails, and where the counts fix the maximum, the log-likelihood it
 *  gains over the null model. */
interface SummaryReading {
  means: number[];
  tails: RowTails | null;
  likelihoodGain?: number;
}

/** The means and tails the summary takes: each row's from the counts where they fix the fit's maximum, with the
 *  likelihood gain; else the fit's means with #675's tails, main's arithmetic. */
function summaryReading(data: GlmData, coefficients: readonly number[], means: number[], fitted: FittedFailures): SummaryReading {
  if (fitted === null) return { means, tails: null };
  const known = knownFit(data, data.design, coefficients.length);
  if (known === null) return { means, tails: means.map((mean, row) => tailsOf(data, fitted, row, mean)) };
  const { maxima, likelihoodGain } = known;
  return { means: maxima.map(({ mean }) => mean), tails: maxima.map(({ tail }) => tail), likelihoodGain };
}

/** The maximum-likelihood fit, or #NUM!; a count fit that fails from its usual start and that zeroRetryEligible
 *  certifies has a finite maximum is retried from coefficients of 0, its first answer kept where that fails too or
 *  retryCertified does not vouch for it. */
export function fitGlm(data: GlmData, model: GlmModel): Read<GlmFit> {
  const first = firstFit(data, model);
  if (!isSpreadsheetErrorValue(first) || model.countRange !== true || !zeroRetryEligible(data.ys, data.design)) return first;
  const settled = irlsFrom(
    fittedRows(data, model),
    model,
    data.design.map(() => 0),
    null,
    iterationsOf(model),
  );
  const retried = isSpreadsheetErrorValue(settled) ? settled : settledFit(data, model, settled, null);
  return isSpreadsheetErrorValue(retried) || !retryCertified(data.ys, data.design, retried.etas, retried.coefficients) ? first : retried;
}

/** The fit from the usual start: equal counts' exact answer, or IRLS from the family's starting means. */
function firstFit(data: GlmData, model: GlmModel): Read<GlmFit> {
  const average = averageOf(model, data);
  const starts = data.ys.map((y) => model.family.start(y, average));
  const exact = equalCountsFit(data, model);
  const settledCoefficients = exact ?? irls(data, model, starts, average);
  return isSpreadsheetErrorValue(settledCoefficients) ? settledCoefficients : settledFit(data, model, settledCoefficients, exact);
}

/** The fit at IRLS's settled coefficients, polished, with its covariance and summary; `exact` the equal counts' answer
 *  where it was taken. */
function settledFit(data: GlmData, model: GlmModel, settledCoefficients: number[], exact: number[] | null): Read<GlmFit> {
  const coefficients = interiorFit(data, model, settledCoefficients, MAX_POLISHING_STEPS);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  // Equal counts' means are the counts themselves, which e^η of their coefficients is only to a rounding.
  const etas = exact === null ? etasAt(data.design, coefficients) : data.ys.map(Math.log);
  const means = exact === null ? meansOf(model, etas) : [...data.ys];
  if (isSpreadsheetErrorValue(means)) return means;
  const fitted = fittedFailuresAt(model, data.design, coefficients);
  const scale = scaleOf(model, data, means, data.ys.length - coefficients.length);
  const covariance = covarianceAt(model, data, { means, etas }, fitted, scale);
  if (isSpreadsheetErrorValue(covariance)) return covariance;
  const reading = summaryReading(data, coefficients, means, fitted);
  const logLikelihoodAt = logLikelihood(model, data, reading.means, reading.tails, scale, etas);
  return {
    coefficients,
    ...covariance,
    logLikelihood: logLikelihoodAt,
    means: reading.means,
    etas,
    scale,
    ...(reading.tails === null ? {} : { rowTails: reading.tails }),
    ...(reading.likelihoodGain === undefined ? {} : { likelihoodGain: reading.likelihoodGain }),
  };
}

/** The constant-only model's log-likelihood, statsmodels' llnull: every mean the weighted mean of
 *  the outcomes, at the fitted model's scale. */
function nullLogLikelihood(model: GlmModel, data: GlmData, scale: number): number {
  // With failure shares from the counts, a common outcome is the null mean itself, not a weighted mean rounded off it;
  // the share links' summaries do not read them yet.
  const tailed = data.failures !== undefined && model.fittedFailure !== undefined;
  const average = tailed ? sharedOrAverage(data) : averageOf(model, data);
  if (model.countRange === true) return sum(data.ys.map((y) => countLogTerm(y, average, Math.log(average))));
  const failureAverage = tailed ? sharedOrAverage({ ...data, ys: data.failures ?? [] }) : null;
  const tails = (row: number): Tails | undefined => (failureAverage === null ? undefined : nullTailsOf(data, row, average, failureAverage));
  return sum(data.ys.map((y, row) => model.family.logLikelihood(y, average, data.weights[row] ?? 1, scale, tails(row))));
}

/** The null model's log-likelihood less the fit's: minus the gain where the fit carries it, else the difference. */
const nullLoss = (model: GlmModel, data: GlmData, fit: GlmFit): number =>
  fit.likelihoodGain === undefined ? nullLogLikelihood(model, data, fit.scale) - fit.logLikelihood : -fit.likelihoodGain;

/** The summary rows under the coefficient table: POISSON.REG's, then the scale. */
export function glmRows(model: GlmModel, data: GlmData, fit: GlmFit): CellValue[][] {
  const n = data.ys.length;
  const tails = fit.rowTails ?? null;
  const coefficients = fit.coefficients.length;
  return [
    ["Log-Likelihood", fit.logLikelihood],
    ["Deviance", totalDeviance(model, data, fit.means, tails, fit.etas)],
    ["Pearson chi2", pearsonChiSquare(model, data, fit.means, tails, fit.etas)],
    ["Pseudo R-squ. (CS)", -Math.expm1((2 * nullLoss(model, data, fit)) / n)],
    ["No. Observations", n],
    ["Df Residuals", n - coefficients],
    // statsmodels' GLM takes one degree for a constant whether or not the design has one.
    ["Df Model", coefficients - 1],
    ["Scale", fit.scale],
  ];
}
