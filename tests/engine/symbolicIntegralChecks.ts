// The checks INTEG.TEXT's engine suites share: the text re-entered as a LAMBDA, F' = f through DERIV.TEXT, F(b) − F(a)
// against INTEGRATE, and the seeded bodies' coefficients and points (rerun with INTEG_SEED=<seed>).

import { formulaValue } from "./formulaAnswers.ts";
import { pick, type Random } from "./seededRandom.ts";

// F' is DERIV.TEXT's text of F, so its rounding is that of two texts' worth of operations.
const DERIVATIVE_AGREEMENT = 1e-8;
// INTEGRATE's own default tolerance is 1.49E-8.
const QUADRATURE_AGREEMENT = 1e-7;

export const closeTo = (actual: unknown, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

/** INTEG.TEXT's answer for a body in x. */
export const integralOf = (body: string): unknown => formulaValue(`=INTEG.TEXT(LAMBDA(x, ${body}))`);

/** The text's value at `point`, re-entered as a LAMBDA. */
export const valueAt = (text: string, point: number): unknown => formulaValue(`=LAMBDA(x, ${text})(${point})`);

/** F(b) − F(a) for the text F. */
export function difference(text: string, a: number, b: number): unknown {
  const [upper, lower] = [valueAt(text, b), valueAt(text, a)];
  return typeof upper === "number" && typeof lower === "number" ? upper - lower : `${String(lower)}…${String(upper)}`;
}

export const SMALL = [1, 2, 3, 0.5, 1.5, -1, -2, -0.5];
export const FUNCTIONS = ["EXP", "SIN", "COS", "SINH", "COSH"];

export const coefficient = (random: Random): string => `(${pick(random, SMALL)})`;

interface Term {
  scale: number;
  shape: string;
}

/** Whether some shape's coefficients sum to 0 (none is 0 alone): the engine takes such a sum as 0 only through its identities. */
function cancelsOnPaper(terms: readonly Term[]): boolean {
  const sums = new Map<string, number>();
  terms.forEach(({ scale, shape }) => sums.set(shape, (sums.get(shape) ?? 0) + scale));
  return [...sums.values()].includes(0);
}

/** A sum of one to three terms, each a coefficient times a shape, redrawn while its terms cancel on paper. */
export function generatedBody(random: Random, shapes: readonly ((random: Random) => string)[]): string {
  const terms = Array.from({ length: 1 + Math.floor(random() * 3) }, () => ({ scale: pick(random, SMALL), shape: pick(random, shapes)(random) }));
  return cancelsOnPaper(terms) ? generatedBody(random, shapes) : terms.map(({ scale, shape }) => `(${scale})*${shape}`).join(" + ");
}

/** F' against f at a point, both through the engine; true where f has no value there. */
export function derivativeMatches(body: string, text: string, point: number): boolean {
  const expected = valueAt(body, point);
  if (typeof expected !== "number") return true;
  const derivativeText = formulaValue(`=DERIV.TEXT(LAMBDA(x, ${text}))`);
  return typeof derivativeText === "string" && closeTo(valueAt(derivativeText, point), expected, DERIVATIVE_AGREEMENT);
}

/** F(b) − F(a) against INTEGRATE's value; true where INTEGRATE answers no number. */
export function integralMatches(body: string, text: string, a: number, b: number): boolean {
  const expected = formulaValue(`=INTEGRATE(LAMBDA(x, ${body}), ${a}, ${b})`);
  return typeof expected !== "number" || closeTo(difference(text, a, b), expected, QUADRATURE_AGREEMENT);
}

export const POINT_RANGE = 4;
export const point = (random: Random): number => Math.round((random() * 2 - 1) * POINT_RANGE * 100) / 100;

export const baseSeed = Number(process.env["INTEG_SEED"] ?? Date.now() % 1_000_000);
