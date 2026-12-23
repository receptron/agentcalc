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
  integratedSeries,
  isConstantSeries,
  lnSeries,
  multiplySeries,
  negateSeries,
  powerSeries,
  recoveredSineCosine,
  scaleSeries,
  sineCosine,
  subtractSeries,
  type Series,
  tanhSeries,
} from "./taylor-series-math";
import { exactInverseTail, type InverseShape } from "./exact-inverse-series-math";
import { arcCosine, arcSine, inverseHyperbolicCosine, inverseHyperbolicTangent, isCircularArgument } from "./trigonometry-math";

export type Outcome = Series | SpreadsheetError;
export const isSeries = (outcome: Outcome): outcome is Series => Array.isArray(outcome);
const orNum = (series: Series | null): Outcome => series ?? NUM_ERROR;

/** What every series of one walk shares: its length. */
interface Walk {
  length: number;
}

type SeriesRule = (args: Series[], walk: Walk) => Outcome;

const one = (walk: Walk): Series => constantSeries(1, walk.length);
const square = (a: Series): Series => multiplySeries(a, a);

const allFinite = (series: Series): boolean => series.every(Number.isFinite);

/** The integral of a′·g(a) from f(a_0) in doubles, or null where g is not analytic or a step leaves the doubles. Each
 *  step is checked, not only the result: the integral drops the product's last term, whose overflow can follow a
 *  cancellation the result would hide. */
function plainInverse(a: Series, walk: Walk, value: number, derivativeFactor: (a: Series, walk: Walk) => Series | null): Series | null {
  const factor = allFinite(square(a)) ? derivativeFactor(a, walk) : null;
  const product = factor !== null && allFinite(factor) ? multiplySeries(derivedSeries(a), factor) : null;
  const series = product !== null && allFinite(product) ? integratedSeries(value, product) : null;
  return series !== null && allFinite(series) ? series : null;
}

/** An inverse function from its derivative a′·g(a): the integral of that series from f(a_0), f being the worksheet
 *  function itself, so TAYLOR answers its error wherever the function does. Where a step of the doubles overflows,
 *  the coefficients are worked exactly instead: a² or a′ passing the largest double once left a false 0. */
function inverse(
  start: (a0: number) => number | SpreadsheetError,
  derivativeFactor: (a: Series, walk: Walk) => Series | null,
  shape: InverseShape,
): SeriesRule {
  return ([a], walk) => {
    if (a === undefined) return VALUE_ERROR;
    const value = start(a[0] ?? 0);
    if (isSpreadsheetErrorValue(value)) return value;
    if (!Number.isFinite(value)) return NUM_ERROR;
    const plain = plainInverse(a, walk, value, derivativeFactor);
    if (plain !== null || !allFinite(a)) return plain ?? NUM_ERROR;
    const tail = exactInverseTail(a, shape);
    return tail === null || !allFinite(tail) ? NUM_ERROR : [value, ...tail];
  };
}

/** 1/sqrt(±a² ± 1), or null where it is not analytic. */
const reciprocalRoot =
  (radicand: (a: Series, walk: Walk) => Series) =>
  (a: Series, walk: Walk): Series | null =>
    powerSeries(radicand(a, walk), -1 / 2);

/** The series with its start set to the worksheet function's own value (TAN's Math.tan, not sin/cos), so a function
 *  applied to it decides its domain on the same number the worksheet does. */
const startingAt = (series: Series | null, value: number): Series | null => (series === null ? null : [value, ...series.slice(1)]);

type SineCosineOf = typeof sineCosine;

const trigonometricBy =
  (pairOf: SineCosineOf) =>
  (pick: (sine: Series, cosine: Series, start: number) => Series | null, hyperbolic = false): SeriesRule =>
  ([a]) => {
    if (a === undefined) return VALUE_ERROR;
    if (!hyperbolic && !isCircularArgument(a[0] ?? 0)) return NUM_ERROR;
    const { sine, cosine } = pairOf(a, hyperbolic);
    return orNum(pick(sine, cosine, a[0] ?? 0));
  };

const trigonometric = trigonometricBy(sineCosine);
const recoveredTrigonometric = trigonometricBy(recoveredSineCosine);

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
    reciprocalRoot((a, walk) => subtractSeries(one(walk), square(a))),
    { squareSign: -1, oneSign: 1, root: true, negated: false },
  ),
  ACOS: inverse(
    arcCosine,
    (a, walk) => {
      const root = reciprocalRoot((b, w) => subtractSeries(one(w), square(b)))(a, walk);
      return root === null ? null : negateSeries(root);
    },
    { squareSign: -1, oneSign: 1, root: true, negated: true },
  ),
  ATAN: inverse(Math.atan, (a, walk) => divideSeries(one(walk), addSeries(one(walk), square(a))), { squareSign: 1, oneSign: 1, root: false, negated: false }),
  ASINH: inverse(
    Math.asinh,
    reciprocalRoot((a, walk) => addSeries(square(a), one(walk))),
    { squareSign: 1, oneSign: 1, root: true, negated: false },
  ),
  ACOSH: inverse(
    inverseHyperbolicCosine,
    reciprocalRoot((a, walk) => subtractSeries(square(a), one(walk))),
    { squareSign: 1, oneSign: -1, root: true, negated: false },
  ),
  ATANH: inverse(inverseHyperbolicTangent, (a, walk) => divideSeries(one(walk), subtractSeries(one(walk), square(a))), {
    squareSign: -1,
    oneSign: 1,
    root: false,
    negated: false,
  }),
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

/** SIN, COS, SINH and COSH with the coefficients their recurrence took past the largest double recovered, for the call
 *  that is TAYLOR's whole answer and nothing else: a recovered coefficient carries an error of up to the limit of
 *  itself, and any rule that reads it, a quotient such as TAN or a difference, can turn that into a wrong answer. */
export const RECOVERED_AS_ANSWER: Readonly<Record<string, SeriesRule>> = {
  SIN: recoveredTrigonometric((sine) => sine),
  COS: recoveredTrigonometric((_sine, cosine) => cosine),
  SINH: recoveredTrigonometric((sine) => sine, true),
  COSH: recoveredTrigonometric((_sine, cosine) => cosine, true),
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
