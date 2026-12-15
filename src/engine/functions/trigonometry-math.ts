/**
 * Excel's trigonometric and hyperbolic functions: Math's own, with Excel's #NUM! / #DIV/0! where an
 * argument has no real answer instead of NaN.
 */

import { DIV_ZERO_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

const DEGREES_PER_HALF_TURN = 180;

/** `rule`, with #NUM! where `inDomain` fails. */
const within =
  (inDomain: (x: number) => boolean, rule: (x: number) => number | SpreadsheetError) =>
  (x: number): number | SpreadsheetError =>
    inDomain(x) ? rule(x) : NUM_ERROR;

const isUnit = (x: number): boolean => Math.abs(x) <= 1;

export const arcSine = within(isUnit, Math.asin);
export const arcCosine = within(isUnit, Math.acos);
// Excel takes ln(x + sqrt(x^2 - 1)), so ACOSH(1E+200) is #NUM! where x^2 overflows.
export const inverseHyperbolicCosine = within((x) => x >= 1 && Number.isFinite(x * x), Math.acosh);
export const inverseHyperbolicTangent = within((x) => Math.abs(x) < 1, Math.atanh);
export const sqrtOfPiTimes = within(
  (x) => x >= 0,
  (x) => Math.sqrt(x * Math.PI),
);

/** ATAN2(x_num, y_num): the angle of the point (x, y) — Excel takes x first, unlike Math.atan2. */
/** `rule`, with #NUM! where its answer overflows (SINH(1000)). */
const finiteOnly =
  (rule: (x: number) => number) =>
  (x: number): number | SpreadsheetError => {
    const answer = rule(x);
    return Number.isFinite(answer) ? answer : NUM_ERROR;
  };

export const hyperbolicSine = finiteOnly(Math.sinh);
export const hyperbolicCosine = finiteOnly(Math.cosh);

export const arcTangentOfPoint = (x: number, y: number): number | SpreadsheetError => (x === 0 && y === 0 ? DIV_ZERO_ERROR : Math.atan2(y, x));

// Divided first, so a value near the largest double does not overflow on the way.
export const toRadians = (degrees: number): number => (degrees / DEGREES_PER_HALF_TURN) * Math.PI;
export const toDegrees = (radians: number): number => (radians / Math.PI) * DEGREES_PER_HALF_TURN;

// SIN, COS, TAN, COT, CSC and SEC take a number below 2^27 in absolute value: SIN(134217727.5) answers,
// SIN(134217728) is #NUM! (recorded). The hyperbolic reciprocals have no such limit (COTH(9999999999999) is 1).
export const CIRCULAR_ARGUMENT_LIMIT = 2 ** 27;

export const isCircularArgument = (x: number): boolean => Math.abs(x) < CIRCULAR_ARGUMENT_LIMIT;

export const sine = within(isCircularArgument, Math.sin);
export const cosine = within(isCircularArgument, Math.cos);
export const tangent = within(isCircularArgument, Math.tan);

/** 1 / `rule(x)`: #DIV/0! where `rule` is 0, and 0 (never -0) where it overflows. */
const reciprocalOf =
  (rule: (x: number) => number) =>
  (x: number): number | SpreadsheetError => {
    const denominator = rule(x);
    if (denominator === 0) return DIV_ZERO_ERROR;
    const answer = 1 / denominator + 0;
    return Number.isFinite(answer) ? answer : NUM_ERROR;
  };

const circularReciprocalOf = (rule: (x: number) => number) => within(isCircularArgument, reciprocalOf(rule));

export const cotangent = circularReciprocalOf(Math.tan);
export const cosecant = circularReciprocalOf(Math.sin);
export const secant = circularReciprocalOf(Math.cos);
export const hyperbolicCotangent = reciprocalOf(Math.tanh);
export const hyperbolicCosecant = reciprocalOf(Math.sinh);
export const hyperbolicSecant = reciprocalOf(Math.cosh);

/** ACOT: the angle in (0, π) whose cotangent is `x`. */
export const arcCotangent = (x: number): number => Math.PI / 2 - Math.atan(x);

/** ACOTH: #NUM! for a number not beyond 1 in absolute value. */
export const inverseHyperbolicCotangent = within(
  (x) => Math.abs(x) > 1,
  (x) => 0.5 * Math.log((x + 1) / (x - 1)),
);
