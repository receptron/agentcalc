/**
 * INTEG.TEXT's antiderivatives in u of TAN, COT, SEC, CSC and TANH, written over the body's own u, so a linear u = a·x + b
 * is integrated as G(u)/a:
 * - ∫tan u = −ln|cos u| and ∫cot u = ln|sin u|;
 * - ∫csc u = ln|tan(u/2)| and ∫sec u = ln|tan(u/2 + π/4)|: the half-angle forms keep their digits near a pole, where
 *   ln|csc u + cot u| and ln|sec u + tan u| would subtract two numbers near 1/ε;
 * - ∫tanh u = ln cosh u, written |u| + ln((1 + (e^(−|u|))²)/2) so the text stays finite where COSH(u) would overflow.
 * - the squares: ∫tan² u = tan u − u, ∫sec² u = tan u, ∫csc² u = −cot u, ∫cot² u = −cot u − u (squareAntiderivative).
 * Pure: it only builds expressions with the writer it is given.
 */

import type { ExactWriter } from "./symbolic-exact-writer";
import type { Expr } from "./symbolic-expression";

export type TangentName = "TAN" | "COT" | "SEC" | "CSC" | "TANH";

const TANGENT_NAMES: readonly string[] = ["TAN", "COT", "SEC", "CSC", "TANH"];

export const isTangentName = (name: string): name is TangentName => TANGENT_NAMES.includes(name);

/** ∫f(u)² du = sign·call(u) − (minusU ? u : 0), from tan² = sec² − 1, cot² = csc² − 1, (tan)′ = sec², (cot)′ = −csc². */
export interface SquareAntiderivative {
  readonly call: "TAN" | "COT";
  readonly sign: 1 | -1;
  /** Whether the antiderivative has −u, the integral of the −1 in tan² = sec² − 1 or cot² = csc² − 1. */
  readonly minusU: boolean;
}

// A Map, so a name such as "constructor" finds nothing; frozen entries, so no caller can change a later answer.
const SQUARES: ReadonlyMap<string, SquareAntiderivative> = new Map([
  ["TAN", Object.freeze<SquareAntiderivative>({ call: "TAN", sign: 1, minusU: true })],
  ["SEC", Object.freeze<SquareAntiderivative>({ call: "TAN", sign: 1, minusU: false })],
  ["CSC", Object.freeze<SquareAntiderivative>({ call: "COT", sign: -1, minusU: false })],
  ["COT", Object.freeze<SquareAntiderivative>({ call: "COT", sign: -1, minusU: true })],
]);

/** The antiderivative of the square of TAN, SEC, CSC or COT; null for any other name. */
export const squareAntiderivative = (name: string): SquareAntiderivative | null => SQUARES.get(name) ?? null;

const HALF_ANGLE_DIVISOR = 2;
const QUARTER_TURN_DIVISOR = 4;
const DOUBLING = 2;

const logAbs = (algebra: ExactWriter, inner: Expr): Expr => algebra.call("LN", algebra.call("ABS", inner));

const halfAngle = (algebra: ExactWriter, u: Expr): Expr => algebra.divide(u, algebra.number(HALF_ANGLE_DIVISOR));

/** |u| + LN((1 + EXP(−|u|)²)/2), which is ln cosh u; squaring EXP(−|u|) keeps −2|u| from overflowing. */
function logCosh(algebra: ExactWriter, u: Expr): Expr {
  const size = algebra.call("ABS", u);
  const decay = algebra.power(algebra.call("EXP", algebra.negate(size)), algebra.number(DOUBLING));
  const mean = algebra.divide(algebra.add(algebra.number(1), decay), algebra.number(DOUBLING));
  return algebra.add(size, algebra.call("LN", mean));
}

/** G(u) whose derivative is the named function of u, over the body's u. */
export function tangentAntiderivative(algebra: ExactWriter, name: TangentName, u: Expr): Expr {
  if (name === "TAN") return algebra.negate(logAbs(algebra, algebra.call("COS", u)));
  if (name === "COT") return logAbs(algebra, algebra.call("SIN", u));
  if (name === "CSC") return logAbs(algebra, algebra.call("TAN", halfAngle(algebra, u)));
  if (name === "TANH") return logCosh(algebra, u);
  const quarterTurn = algebra.divide(algebra.call("PI"), algebra.number(QUARTER_TURN_DIVISOR));
  return logAbs(algebra, algebra.call("TAN", algebra.add(halfAngle(algebra, u), quarterTurn)));
}
