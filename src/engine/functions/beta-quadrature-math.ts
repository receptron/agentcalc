/**
 * ∫ f_A(x)·g(x) dx over a beta density A, for the A/B comparisons. A shape below SMOOTH_SHAPE is
 * integrated over t = logit(x): there the density, x^α (1 − x)^β / B(α, β), has neither the singularity
 * of a shape below 1 nor the cusp of one just above it, and decays exponentially. Larger shapes are
 * integrated over x where a double places their spread there, else over t, and not at all (NaN) where
 * neither does. g is handed the point with ln x and ln(1 − x) both kept exactly,
 * since a shape below 1 piles its mass within far less than a double's spacing of 0 or 1. Pure.
 */

import { FAR_LOGIT, upperTailPastFarLogit } from "./beta-far-tail-math";
import { lossBelowMean } from "./beta-loss-series-math";
import { liftedIntegral } from "./lifted-integral-math";
import { integrate } from "./quadrature";
import { betaFront, logBeta, regularizedBetaFromLogs } from "./special-functions";

export interface BetaShape {
  alpha: number;
  beta: number;
}

/** A point of (0, 1) with its logarithm and its complement's, each accurate on its own. */
export interface UnitPoint {
  x: number;
  logX: number;
  logComplement: number;
}

// The quadrature's relative tolerance, and the spreads (in standard deviations) where its pieces break.
export const RELATIVE_TOLERANCE = 1e-12;
// A density e^E carries E's rounding, ε·|E|, which for E in the hundreds is past QUADPACK's 50ε: a piece whose rules
// agree to the answer's own relative tolerance is settled, rather than halved on that noise until the budget runs out.
export const DENSITY_ROUNDOFF = RELATIVE_TOLERANCE;
export const SPREADS = [-40, -12, -6, -3, -1, 0, 1, 3, 6, 12, 40];
// Past this ln B(α, β), A's density over t, at most 1/B(α, β), is subnormal everywhere and keeps few digits: lifted by
// e^this it is at most 1 and keeps them all, and the integral is returned by it.
const LOG_DENSITY_LIFT = -Math.log(2 ** -1022);
export const densityLogLift = ({ alpha, beta }: BetaShape): number => (logBeta(alpha, beta) > LOG_DENSITY_LIFT ? LOG_DENSITY_LIFT : 0);
// At or above this, (1 − x)^(β−1) and x^(α−1) are twice differentiable at the ends and the integral can be taken over x.
export const SMOOTH_SHAPE = 3;
// Over t, the density falls as e^(αt) below and e^(−βt) above: this many e-folds of the smaller shape below 1 bound the tails.
export const TAIL_E_FOLDS = 45;

export const meanOf = ({ alpha, beta }: BetaShape): number => alpha / (alpha + beta);
// Each factor is taken apart, since the product αβ and (α + β)²(α + β + 1) overflow for huge shapes.
export const spreadOf = ({ alpha, beta }: BetaShape): number =>
  (Math.sqrt(alpha / (alpha + beta)) * Math.sqrt(beta / (alpha + beta))) / Math.sqrt(alpha + beta + 1);
const log1pExp = (v: number): number => (v > 0 ? v + Math.log1p(Math.exp(-v)) : Math.log1p(Math.exp(v)));

export const pointAtX = (x: number): UnitPoint => ({ x, logX: Math.log(x), logComplement: Math.log1p(-x) });
export const pointAtLogit = (t: number): UnitPoint => ({ x: 1 / (1 + Math.exp(-t)), logX: -log1pExp(-t), logComplement: -log1pExp(t) });

// Past t ≈ −709.8, 1 + e^(−t) overflows and x reads 0 though ln x is kept; a subnormal x is still a double from it.
export const keptSubnormal = (point: UnitPoint): UnitPoint => (point.x > 0 ? point : { ...point, x: Math.exp(point.logX) });

/** ln(x^α (1 − x)^β / B(α, β)) at a point, by the deviance form where Stirling's applies: for large shapes the terms
 *  α ln x, β ln(1 − x) and ln B cancel, each carrying rounding far past the answer's. */
const logFrontAt = (point: UnitPoint, { alpha, beta }: BetaShape): number =>
  betaFront(point.logX, point.logComplement, point.x, Math.exp(point.logComplement), alpha, beta).log;

/** P(X ≤ x) for X ~ shape. */
export const cdfAt = (point: UnitPoint, { alpha, beta }: BetaShape): number => regularizedBetaFromLogs(point.logX, point.logComplement, alpha, beta);
/** P(X > x) for X ~ shape. */
export const upperTailAt = (point: UnitPoint, { alpha, beta }: BetaShape): number => regularizedBetaFromLogs(point.logComplement, point.logX, beta, alpha);

/** The point e^u·x, or null past 1. */
export function scaledPoint(point: UnitPoint, u: number): UnitPoint | null {
  const logX = u + point.logX;
  if (logX >= 0) return null;
  // ln(1 − x): log1p keeps a tiny x, which 1 − x would round away; near 1, expm1 keeps the small complement.
  const logComplement = logX < -Math.LN2 ? Math.log1p(-Math.exp(logX)) : Math.log(-Math.expm1(logX));
  return { x: Math.exp(logX), logX, logComplement };
}

/** Where the pieces break over x: each shape's mean and spreads about it (B's scaled by 1/scale), and the scaled B's
 *  end, within (0, 1). */
export function interiorBreaks(a: BetaShape, b: BetaShape, scale: number): number[] {
  const around = (shape: BetaShape, factor: number): number[] => SPREADS.map((k) => (meanOf(shape) + k * spreadOf(shape)) / factor);
  // A scaled B ends at x = 1/scale, where the integrand turns.
  return [...around(a, 1), ...around(b, scale), 1 / scale].filter((x) => x > 0 && x < 1);
}

export const sortedUnique = (values: number[]): number[] => [...new Set(values)].toSorted((x, y) => x - y);

// B's distribution falls as Γ(αB, βB·x) only where x is far below 1; breaks past this would split pieces about a mean near 1.
const NEAR_ZERO_REACH = 1 / 2;

// B's distribution falls as its gamma tail, (βB·x)^(αB − 1)·e^(−βB·x), only where βB·x is a multiple of αB.
const GAMMA_TAIL_REACH = 2;

/** Breaks about P(pB > pA)'s integrand near 0, where A's density x^(αA − 1)·e^(−βA·x) meets B's distribution in its
 *  gamma tail: their product is the shape Beta(αA + αB, βA + βB). Placed only where that product is a peak of its own,
 *  more than one of A's spreads below A's mean, GAMMA_TAIL_REACH times B's mean, and below NEAR_ZERO_REACH,
 *  and kept below A's mean and NEAR_ZERO_REACH, where its form holds: elsewhere they would only split the tolerance. */
export const tailProductBreaks = (a: BetaShape, b: BetaShape): number[] => {
  const { mean, spread } = productMoments(a, b);
  const below = Math.min(meanOf(a), NEAR_ZERO_REACH);
  const pastB = GAMMA_TAIL_REACH * meanOf(b);
  if (!(mean < Math.min(meanOf(a) - spreadOf(a), NEAR_ZERO_REACH) && mean >= pastB)) return [];
  return SPREADS.map((k) => mean + k * spread).filter((x) => x > 0 && x < below);
};

/** The mean and spread of Beta(αA + αB, βA + βB), from halved shapes where the sums overflow though each arm's do not. */
const productMoments = (a: BetaShape, b: BetaShape): { mean: number; spread: number } => {
  const product = { alpha: a.alpha + b.alpha, beta: a.beta + b.beta };
  if (Number.isFinite(product.alpha + product.beta)) return { mean: meanOf(product), spread: spreadOf(product) };
  const halved = { alpha: a.alpha / 2 + b.alpha / 2, beta: a.beta / 2 + b.beta / 2 };
  return { mean: meanOf(halved), spread: spreadOf(halved) * Math.SQRT1_2 };
};

// ln(α/β), the logit of the mean, taken from the shapes: 1 − mean rounds to 0 when β is far below α.
const logitCentreOf = ({ alpha, beta }: BetaShape): number => Math.log(alpha) - Math.log(beta);
// The density's curvature scale over t about the centre: for large shapes, its spread as a near-normal density.
export const logitSpreadOf = ({ alpha, beta }: BetaShape): number => Math.sqrt(1 / alpha + 1 / beta);

/** Breaks at a shape's logit spreads about its centre, which its x breaks lose once they round to 1. */
export const aroundLogit = (shape: BetaShape): number[] => SPREADS.map((k) => logitCentreOf(shape) + k * logitSpreadOf(shape));

/** Breaks a route adds over t: logits taken as they are, shapes whose spreads widen the tails' bounds, and a ceiling
 *  past which the upper tail is taken in closed form. */
interface LogitExtras {
  logits?: readonly number[];
  reach?: readonly BetaShape[];
  ceiling?: number;
}

/** The logit spreads of shapes whose transitions an upper tail's bound is measured from. */
const reachLogits = (shapes: readonly BetaShape[]): number[] => shapes.flatMap(aroundLogit).filter(Number.isFinite);

/** Where A's upper tail over t ends, from its centre, 0 and `reach`, uncapped. */
const upperTailBound = (a: BetaShape, reach: readonly number[]): number => Math.max(logitCentreOf(a), 0, ...reach) + TAIL_E_FOLDS / Math.min(a.beta, 1);

/** Breaks over t: the interior breaks' logits, `extra.logits` as they are, each of `placedShapes` at its logit spreads, 0, and doubling steps from
 *  A's centre out to each tail's bound; none when a tail's bound is past the largest double (a shape too small for
 *  its tail to be integrated). Over t the density falls as e^{αt} below 0 and e^{−βt} above it, so each bound is
 *  measured from 0 and from `extra.reach`'s spreads as well as from the centre: a shape below 1 puts its centre far out while its weighted integrand can still matter near t = 0.
 *  The upper bound stops at `extra.ceiling`, and the centre with it. */
export function logitBreaks(a: BetaShape, interior: readonly number[], placedShapes: readonly BetaShape[], extra: LogitExtras = {}): number[] {
  const centre = logitCentreOf(a);
  // B's transition, where g turns, can lie past A's own tails: the weighted integrand then lives beyond it.
  const reach = reachLogits(extra.reach ?? []);
  const low = Math.min(centre, 0, ...reach) - TAIL_E_FOLDS / Math.min(a.alpha, 1);
  const high = Math.min(upperTailBound(a, reach), extra.ceiling ?? Number.POSITIVE_INFINITY);
  if (![centre, low, high].every(Number.isFinite)) return [];
  const around = placedShapes.flatMap(aroundLogit);
  const steps = (end: number): number[] =>
    Array.from({ length: Math.ceil(Math.log2(Math.abs(end - centre))) + 1 }, (_, k) => centre + Math.sign(end - centre) * 2 ** k);
  const inside = [0, ...interior.map((x) => Math.log(x / (1 - x))), ...(extra.logits ?? []), ...around, ...steps(low), ...steps(high)].filter(
    (t) => t > low && t < high,
  );
  return sortedUnique([low, ...(centre < high ? [centre] : []), ...inside, high]);
}

// Over x a spread at least this many doubles' spacings at the mean is resolved; `takesX` says when a narrower one is.
const RESOLVED_SPACINGS = 2 ** 30;
// Over t a spread narrower than this many doubles' spacings about its centre is not placed closely enough for the
// quadrature's agreement.
export const PLACED_SPACINGS = 2 ** 20;

/** How many doubles' spacings a shape's logit spread spans about its centre: a point t, and x from it, is placed to
 *  ε·max(|t|, 1). */
export const placedSpacings = (shape: BetaShape): number => logitSpreadOf(shape) / (Number.EPSILON * Math.max(Math.abs(logitCentreOf(shape)), 1));

/** How many doubles' spacings a shape's spread spans in x about its mean: x is placed to ε·x. */
export const placedSpacingsInX = (shape: BetaShape): number => spreadOf(shape) / (meanOf(shape) * Number.EPSILON);

/** Whether a smooth shape's spread in x spans enough doubles' spacings to be placed there. g reads a point through
 *  its logarithms, which carry ε·|ln x|, so a small mean places its spread by that factor less. */
const placedInX = (a: BetaShape): boolean =>
  Math.min(a.alpha, a.beta) >= SMOOTH_SHAPE && spreadOf(a) > 0 && placedSpacingsInX(a) / Math.max(1, Math.abs(Math.log(meanOf(a)))) >= PLACED_SPACINGS;

/** Whether A is integrated over x on the large-count route: a smooth shape whose spread in x is resolved, or spans more doubles than over t and
 *  enough to be placed, which a small mean's does by about |ln mean|. */
export function takesX(a: BetaShape): boolean {
  if (Math.min(a.alpha, a.beta) < SMOOTH_SHAPE || !(spreadOf(a) > 0)) return false;
  const inX = placedSpacingsInX(a);
  return inX >= RESOLVED_SPACINGS || (inX >= PLACED_SPACINGS && inX > placedSpacings(a));
}

// An arm whose shapes sum past the largest double has no mean or spread to place breaks by.
const summable = ({ alpha, beta }: BetaShape): boolean => Number.isFinite(alpha + beta);

/** What P(pB > pA) adds to a plain integral: `breaks` among the interior ones, `logits` among those over t, and `far`,
 *  the part past FAR_LOGIT. */
interface UpperTailParts {
  breaks: readonly number[];
  logits: readonly number[];
  far: number | null;
}
const NO_TAIL_PARTS: UpperTailParts = { breaks: [], logits: [], far: null };

/** ∫ A's density · g(point) over (0, 1), an answer far below 1 taken again lifted (`liftedIntegral`), with `tail`'s
 *  parts; NaN where an arm's shapes overflow their sum or, with no `far`, A's tail lies past the largest double over
 *  t, which no point can hold. */
function liftedOverBeta(a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, logScale: number, tail: UpperTailParts): number {
  if (!summable(a) || !summable(b)) return Number.NaN;
  return liftedIntegral((lift) => integratedOverBeta(a, b, lift === 1 ? g : (point) => g(point) * lift, logScale, liftedTail(tail, lift)));
}

const liftedTail = (tail: UpperTailParts, lift: number): UpperTailParts => ({ ...tail, far: tail.far === null ? null : tail.far * lift });

export const overBeta = (a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, logScale = 0): number => liftedOverBeta(a, b, g, logScale, NO_TAIL_PARTS);

/** P(pB > pA) = ∫ A's density · P(pB > x): only here does the integrand fall with B's distribution far below A's bulk,
 *  so only here are `tailProductBreaks` added, a loss or a distribution would only split its tolerance over them; and
 *  its part past FAR_LOGIT is taken in closed form (`upperTailPastFarLogit`). */
const overBetaUpperTail = (a: BetaShape, b: BetaShape): number =>
  liftedOverBeta(a, b, (point) => upperTailAt(point, b), 0, {
    breaks: tailProductBreaks(a, b),
    logits: belowCeilingLogits(a, b),
    far: upperTailPastFarLogit(a, b),
  });

/** ln(p + q), from halves where the sum overflows though each term does not. */
const logSum = (p: number, q: number): number => (Number.isFinite(p + q) ? Math.log(p + q) : Math.log(p / 2 + q / 2) + Math.LN2);

/** The logit spreads of the product Beta(αA + αB, βA + βB), only where βA < 1, B's centre lies below A's, and the
 *  ceiling cuts A's upper bound as `logitBreaks` measures it from `reach`. A's density then has no spread of its own
 *  to break at, and where its mass meets g's tail the integrand follows the product, which neither A's breaks nor
 *  x breaks with both means rounding to 1 place. A concentrated A, or g near flat over its mass, keeps main's. */
export function belowCeilingLogits(a: BetaShape, b: BetaShape, reach: readonly BetaShape[] = []): number[] {
  const separatedTail = a.beta < 1 && logitCentreOf(b) < logitCentreOf(a);
  if (!separatedTail || !(upperTailBound(a, reachLogits(reach)) > FAR_LOGIT)) return [];
  const centre = logSum(a.alpha, b.alpha) - logSum(a.beta, b.beta);
  const spread = Math.sqrt(1 / (a.alpha + b.alpha) + 1 / (a.beta + b.beta));
  return SPREADS.map((k) => centre + k * spread);
}

/** ∫ A's density · g(point) over (0, 1): over x where a double places A's spread there (`placedInX`), else over t,
 *  up to FAR_LOGIT and `far` past it where that is given; NaN where neither does (`PLACED_SPACINGS`), as no point
 *  between its doubles holds its mass. Over x each node is its own point, while over t a point's x is rounded beside
 *  its exact logarithms, so x is kept wherever it places A. */
function integratedOverBeta(
  a: BetaShape,
  b: BetaShape,
  g: (point: UnitPoint) => number,
  logScale: number,
  { breaks: extra, logits, far }: UpperTailParts,
): number {
  const interior = [...interiorBreaks(a, b, Math.exp(logScale)), ...extra];
  // ½ breaks the pieces as t = 0 does over t: the expected loss is taken in halves split there.
  if (placedInX(a)) return integrate((x) => densityTimes(x, a, g), sortedUnique([0, ...interior, 1 / 2, 1]), RELATIVE_TOLERANCE, DENSITY_ROUNDOFF);
  // A's logit spreads, and those of A weighted by x, Beta(α + 1, β), where the loss peaks: beside a huge β a tiny α
  // spreads A over thousands of units of t, far from that peak. Not B's, which the large route adds: they split the
  // pieces where the loss's difference form is least accurate, and the ordinary route's answers there are held.
  const breaks = logitBreaks(a, interior, [a, { alpha: a.alpha + 1, beta: a.beta }], { logits, ...(far === null ? {} : { ceiling: FAR_LOGIT }) });
  if (breaks.length === 0 || placedSpacings(a) < PLACED_SPACINGS) return Number.NaN;
  const logLift = densityLogLift(a);
  const integrand = (t: number): number => {
    const point = keptSubnormal(pointAtLogit(t));
    const density = Math.exp(logFrontAt(point, a) + logLift);
    return density === 0 ? 0 : density * g(point);
  };
  return integrate(integrand, breaks, RELATIVE_TOLERANCE, DENSITY_ROUNDOFF) / Math.exp(logLift) + pastCeiling(breaks, far);
}

/** `far` where the breaks stop at FAR_LOGIT, else 0: a bound short of it already holds A's whole tail. */
export const pastCeiling = (breaks: readonly number[], far: number | null): number => (far !== null && breaks.at(-1) === FAR_LOGIT ? far : 0);

// g is not read where A's density is 0: there it may be NaN, from a tail nothing weights.
function densityTimes(x: number, a: BetaShape, g: (point: UnitPoint) => number): number {
  if (x <= 0 || x >= 1) return 0;
  const point = pointAtX(x);
  const density = Math.exp(logFrontAt(point, a) - point.logX - point.logComplement);
  return density === 0 ? 0 : density * g(point);
}

/** E[max(x − pB, 0)] at A's point x by `cdf`: x·F_B(x) − E[pB]·F_B⁺(x), B⁺ = Beta(αB + 1, βB). */
export function lossByDifference(cdf: (point: UnitPoint, shape: BetaShape) => number, b: BetaShape): (point: UnitPoint) => number {
  const raised = { alpha: b.alpha + 1, beta: b.beta };
  return (point) => point.x * cdf(point, b) - meanOf(b) * cdf(point, raised);
}

/** E[max(x − pB, 0)] as (x − E[pB])·F_B(x) + x^α (1 − x)^β / ((α + β) B(α, β)), by I_x(α + 1, β)'s recurrence, for
 *  a B whose α + 1 rounds: B⁺ would read as B and the difference lose its second term. */
function lossByRecurrence(b: BetaShape): (point: UnitPoint) => number {
  const mean = meanOf(b);
  return (point) => (point.x - mean) * cdfAt(point, b) + Math.exp(logFrontAt(point, b)) / (b.alpha + b.beta);
}

const raisesExactly = ({ alpha }: BetaShape): boolean => alpha + 1 - alpha === 1;

/** The reads the A/B comparisons take from a quadrature, so ordinary and large counts can each pick theirs. */
export interface BetaQuadrature {
  /** ∫ A's density · g over (0, 1); `logScale` is u where g reads B at e^u·x, for the lift. */
  overBeta: (a: BetaShape, b: BetaShape, g: (point: UnitPoint) => number, logScale?: number) => number;
  /** P(pB > pA) = ∫ A's density · P(pB > x) dx. */
  overBetaUpperTail: (a: BetaShape, b: BetaShape) => number;
  cdfAt: (point: UnitPoint, shape: BetaShape) => number;
  upperTailAt: (point: UnitPoint, shape: BetaShape) => number;
  scaledPoint: (point: UnitPoint, u: number) => UnitPoint | null;
  /** E[max(x − pB, 0)] at A's point x. */
  conditionalLoss: (b: BetaShape) => (point: UnitPoint) => number;
  /** The most a finite expected loss of choosing B can be beside A. */
  lossCeiling: (a: BetaShape) => number;
  /** Whether the expected loss is taken in parts split at ½, each half in the orientation that keeps its points below ½. */
  splitsLossAtHalf: boolean;
}

export const ORDINARY_COUNT_QUADRATURE: BetaQuadrature = {
  overBeta,
  overBetaUpperTail,
  cdfAt,
  upperTailAt,
  scaledPoint,
  conditionalLoss: (b) => {
    const difference = raisesExactly(b) ? lossByDifference(cdfAt, b) : lossByRecurrence(b);
    return (point) => {
      const kept = keptSubnormal(point);
      return lossBelowMean(kept, b) ?? difference(kept);
    };
  },
  lossCeiling: () => Number.POSITIVE_INFINITY,
  splitsLossAtHalf: true,
};
