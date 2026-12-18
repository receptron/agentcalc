/**
 * TAYLOR's rule for each supported function on truncated Taylor series. #NUM! where the function is not
 * analytic at x0 (ABS or SIGN of 0, LN of 0, a fractional power of 0, an inverse function at the edge of
 * its domain, a pole), and where the function itself is #NUM! there (a circular function of 2^27 or more). Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import {
  addSeries,
  constantSeries,
  derivedSeries,
  divideSeries,
  expSeries,
  integratedProduct,
  integratedSeries,
  isConstantSeries,
  lnSeries,
  multiplySeries,
  negateSeries,
  powerSeries,
  scaleSeries,
  sineCosine,
  subtractSeries,
  type Series,
  tanhSeries,
} from "./taylor-series-math";
import { arcCosine, arcSine, inverseHyperbolicCosine, inverseHyperbolicTangent, isCircularArgument } from "./trigonometry-math";

export type Outcome = Series | SpreadsheetError;
export const isSeries = (outcome: Outcome): outcome is Series => Array.isArray(outcome);
const orNum = (series: Series | null): Outcome => series ?? NUM_ERROR;

/** What every series of one walk shares: its length. */
interface Walk {
  length: number;
}

type SeriesRule = (args: Series[], walk: Walk) => Outcome;

const square = (a: Series): Series => multiplySeries(a, a);

/** g(a) with its 1 written as `unitSquared`, a constant series: a′·g(a) = s^degree·b′·g_s(b) for b = s·a, s a power of
 *  two, where g_s is g with s² for its 1. */
type ScaledFactor = (b: Series, unitSquared: Series) => Series | null;

/** The power of two that brings a start whose square passes the largest double near 1, so the radicand built from it
 *  stays in range; 1 where the square does not pass it, where scaling would lose a digit of a coefficient, or where
 *  the scaled square still passes it. */
function startScale(a: Series): number {
  const a0 = a[0] ?? 0;
  if (!Number.isFinite(a0) || Number.isFinite(a0 * a0)) return 1;
  const scale = 2 ** -Math.floor(Math.log2(Math.abs(a0)));
  const scaled = scaleSeries(a, scale);
  const keepsDigits = a.every((value, k) => (scaled[k] ?? 0) / scale === value);
  return keepsDigits && square(scaled).every(Number.isFinite) ? scale : 1;
}

/** An inverse function from its derivative a′·g(a): the integral of that series from f(a_0), f being the worksheet
 *  function itself, so TAYLOR answers its error wherever the function does. g is worked on the scaled series where
 *  a_0² passes the largest double, and its coefficients scaled back once at the end. */
function inverse(start: (a0: number) => number | SpreadsheetError, factorOf: ScaledFactor, degree: number): SeriesRule {
  return ([a], walk) => {
    if (a === undefined) return VALUE_ERROR;
    const value = start(a[0] ?? 0);
    if (isSpreadsheetErrorValue(value)) return value;
    const scale = startScale(a);
    const b = scale === 1 ? a : scaleSeries(a, scale);
    const factor = factorOf(b, constantSeries(scale * scale, walk.length));
    if (!Number.isFinite(value) || factor === null) return NUM_ERROR;
    const integrated = integralOf(value, b, factor);
    return scale === 1 ? integrated : integrated.map((c, k) => (k === 0 ? c : c * scale ** degree));
  };
}

/** A series built from b and the constant series of the 1 it stands for. */
type Radicand = (b: Series, unitSquared: Series) => Series;

/** The integral of b′·g(b) from `value`. Its coefficients past the largest double are recovered only where b² is in
 *  range: a square that passed it leaves g finite but wrong, as 1/(1 + ∞) = 0, and recovering a coefficient from it
 *  would put a wrong number where #NUM! stood. */
const integralOf = (value: number, b: Series, factor: Series): Series =>
  square(b).every(Number.isFinite) ? integratedProduct(value, b, factor) : integratedSeries(value, multiplySeries(derivedSeries(b), factor));

/** 1/sqrt(radicand), or null where it is not analytic. */
const reciprocalRoot =
  (radicand: Radicand): ScaledFactor =>
  (b, unitSquared) =>
    powerSeries(radicand(b, unitSquared), -1 / 2);

/** 1/denominator. */
const reciprocal =
  (denominator: Radicand): ScaledFactor =>
  (b, unitSquared) =>
    divideSeries(constantSeries(1, b.length), denominator(b, unitSquared));

/** The series with its start set to the worksheet function's own value (TAN's Math.tan, not sin/cos), so a function
 *  applied to it decides its domain on the same number the worksheet does. */
const startingAt = (series: Series | null, value: number): Series | null => (series === null ? null : [value, ...series.slice(1)]);

const trigonometric =
  (pick: (sine: Series, cosine: Series, start: number) => Series | null, hyperbolic = false): SeriesRule =>
  ([a]) => {
    if (a === undefined) return VALUE_ERROR;
    if (!hyperbolic && !isCircularArgument(a[0] ?? 0)) return NUM_ERROR;
    const { sine, cosine } = sineCosine(a, hyperbolic);
    return orNum(pick(sine, cosine, a[0] ?? 0));
  };

/** The sign of a series' start, or null at 0 where ABS and SIGN are not analytic. */
const startSign = (a: Series): number | null => (a[0] === undefined || a[0] === 0 ? null : Math.sign(a[0]));

export const SERIES_RULES: Readonly<Record<string, SeriesRule>> = {
  EXP: ([a]) => (a === undefined ? VALUE_ERROR : expSeries(a)),
  LN: ([a]) => (a === undefined ? VALUE_ERROR : orNum(lnSeries(a))),
  LOG: ([a, base], walk) => logarithm(a, base ?? constantSeries(10, walk.length)),
  LOG10: ([a], walk) => logarithm(a, constantSeries(10, walk.length)),
  SQRT: ([a]) => (a === undefined ? VALUE_ERROR : orNum(powerSeries(a, 1 / 2))),
  POWER: ([base, exponent]) => (base === undefined || exponent === undefined ? VALUE_ERROR : power(base, exponent)),
  SIN: trigonometric((sine) => sine),
  COS: trigonometric((_sine, cosine) => cosine),
  TAN: trigonometric((sine, cosine, start) => startingAt(divideSeries(sine, cosine), Math.tan(start))),
  COT: trigonometric((sine, cosine, start) => startingAt(divideSeries(cosine, sine), 1 / Math.tan(start))),
  SEC: trigonometric((_sine, cosine) => divideSeries(constantSeries(1, cosine.length), cosine)),
  CSC: trigonometric((sine) => divideSeries(constantSeries(1, sine.length), sine)),
  SINH: trigonometric((sine) => sine, true),
  COSH: trigonometric((_sine, cosine) => cosine, true),
  TANH: ([a]) => (a === undefined ? VALUE_ERROR : tanhSeries(a)),
  ASIN: inverse(
    arcSine,
    reciprocalRoot((b, unit) => subtractSeries(unit, square(b))),
    0,
  ),
  ACOS: inverse(
    arcCosine,
    (b, unit) => {
      const root = reciprocalRoot((c, u) => subtractSeries(u, square(c)))(b, unit);
      return root === null ? null : negateSeries(root);
    },
    0,
  ),
  ATAN: inverse(
    Math.atan,
    reciprocal((b, unit) => addSeries(unit, square(b))),
    1,
  ),
  ASINH: inverse(
    Math.asinh,
    reciprocalRoot((b, unit) => addSeries(square(b), unit)),
    0,
  ),
  ACOSH: inverse(
    inverseHyperbolicCosine,
    reciprocalRoot((b, unit) => subtractSeries(square(b), unit)),
    0,
  ),
  ATANH: inverse(
    inverseHyperbolicTangent,
    reciprocal((b, unit) => subtractSeries(unit, square(b))),
    1,
  ),
  ABS: ([a]) => {
    const sign = a === undefined ? null : startSign(a);
    return a === undefined || sign === null ? NUM_ERROR : scaleSeries(a, sign);
  },
  SIGN: ([a], walk) => {
    const sign = a === undefined ? null : startSign(a);
    return sign === null ? NUM_ERROR : constantSeries(sign, walk.length);
  },
  PI: (_args, walk) => constantSeries(Math.PI, walk.length),
};

/** LN(a)/LN(base). */
function logarithm(a: Series | undefined, base: Series): Outcome {
  if (a === undefined) return VALUE_ERROR;
  const [lnA, lnBase] = [lnSeries(a), lnSeries(base)];
  return lnA === null || lnBase === null ? NUM_ERROR : orNum(divideSeries(lnA, lnBase));
}

/** base^exponent: a constant exponent by the power recurrence, otherwise EXP(exponent·LN(base)). */
export function power(base: Series, exponent: Series): Outcome {
  if (isConstantSeries(exponent)) return orNum(powerSeries(base, exponent[0] ?? 0));
  const lnBase = lnSeries(base);
  return lnBase === null ? NUM_ERROR : expSeries(multiplySeries(exponent, lnBase));
}
