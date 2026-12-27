// The checks INTEG.TEXT's engine suites share: the text re-entered as a LAMBDA, F' = f through DERIV.TEXT, F(b) − F(a)
// against INTEGRATE, and the seeded bodies' coefficients and points (rerun with INTEG_SEED=<seed>).

import assert from "node:assert/strict";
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

// Points inside every generated shape's domain, off 0 where x^0 has no value.
const SAMPLE_POINTS = [-2.2, 0.3, 1.7];
// A sum of terms that is constant moves by no more than rounding, relative to its largest term.
const CONSTANT_SUM_AGREEMENT = 1e-9;

/** Whether the terms add up to a constant at the sample points: a sum the engine reads as a constant only through its identities. */
function sumsToConstant(terms: readonly string[]): boolean {
  const values = terms.map((term) => SAMPLE_POINTS.map((at) => valueAt(term, at)));
  const finite = values.flat().filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  if (finite.length !== terms.length * SAMPLE_POINTS.length) return false;
  const sums = SAMPLE_POINTS.map((_, k) => terms.reduce((sum, _term, i) => sum + Number(values[i]?.[k]), 0));
  const largest = Math.max(1, ...finite.map(Math.abs));
  return sums.every((sum) => Math.abs(sum - (sums[0] ?? 0)) <= CONSTANT_SUM_AGREEMENT * largest);
}

/** Whether two or more of the terms add up to a constant, as `(-2)*(x + 0.5)^2 + (2)*(-x - 0.5)^2` does. */
function hasConstantSubsum(terms: readonly string[]): boolean {
  const subsets = Array.from({ length: 2 ** terms.length }, (_, mask) => terms.filter((_term, i) => (mask >> i) & 1));
  return subsets.some((subset) => subset.length > 1 && sumsToConstant(subset));
}

/** A sum of one to three terms, each a coefficient times a shape, redrawn while some of its terms add up to a constant. */
export function generatedBody(random: Random, shapes: readonly ((random: Random) => string)[]): string {
  const terms = Array.from({ length: 1 + Math.floor(random() * 3) }, () => `${coefficient(random)}*${pick(random, shapes)(random)}`);
  return hasConstantSubsum(terms) ? generatedBody(random, shapes) : terms.join(" + ");
}

/** F' against f at a point, both through the engine; true where f has no value there. */
export function derivativeMatches(body: string, text: string, point: number): boolean {
  const expected = valueAt(body, point);
  if (typeof expected !== "number") return true;
  const derivativeText = formulaValue(`=DERIV.TEXT(LAMBDA(x, ${text}))`);
  return typeof derivativeText === "string" && closeTo(valueAt(derivativeText, point), expected, DERIVATIVE_AGREEMENT);
}

// quad can misjudge a flat zero inside [a, b] past its own error estimate (TANH^6 on seed 938086), so a miss is re-checked
// on pieces at a tighter tolerance; at two counts, since one count's pieces can round alike to a wrong text's slip.
export const CONFIRMING_PIECES = [8, 16];
export const CONFIRMING_TOLERANCE = 1e-10;

/** INTEGRATE's pieces of [a, b] added up, with the error they may carry: the tolerance of each, absolute or relative. */
export interface PiecewiseSum {
  sum: number;
  errorBudget: number;
}

const quadratureFormula = (body: string, a: number, b: number, tolerance = ""): string =>
  `=INTEGRATE(LAMBDA(x, ${body}), ${a}, ${b}${tolerance === "" ? "" : `, ${tolerance}`})`;

/** The INTEGRATE formulas over `count` equal pieces of [a, b], each at the confirming tolerance. */
export function pieceFormulas(body: string, a: number, b: number, count: number): string[] {
  const edges = Array.from({ length: count + 1 }, (_, i) => a + ((b - a) * i) / count);
  return edges.slice(1).map((edge, i) => quadratureFormula(body, edges[i] ?? a, edge, String(CONFIRMING_TOLERANCE)));
}

/** The pieces' values added up, with a budget of the confirming tolerance for each, absolute or relative; not a number
 *  where some piece has none. */
export function piecewiseSum(pieces: readonly unknown[]): PiecewiseSum {
  const values = pieces.map((piece) => (typeof piece === "number" ? piece : Number.NaN));
  const errorBudget = values.reduce((total, value) => total + CONFIRMING_TOLERANCE * Math.max(1, Math.abs(value)), 0);
  return { sum: values.reduce((total, value) => total + value, 0), errorBudget };
}

/** Whether `found` is confirmed: permitted only where it is off every piecewise sum by no more than the agreement less
 *  that sum's error budget, so pieces that cancel to their errors confirm nothing. */
export const confirmedByPieces = (found: unknown, sums: readonly PiecewiseSum[]): boolean =>
  typeof found === "number" &&
  sums.length > 0 &&
  sums.every(({ sum, errorBudget }) => Math.abs(found - sum) + errorBudget <= QUADRATURE_AGREEMENT * Math.max(1, Math.abs(sum)));

/** F(b) − F(a) against INTEGRATE's value, a miss confirmed by INTEGRATE over pieces; true where INTEGRATE answers no number. */
export function integralMatches(body: string, text: string, a: number, b: number): boolean {
  const expected = formulaValue(quadratureFormula(body, a, b));
  if (typeof expected !== "number") return true;
  const found = difference(text, a, b);
  if (closeTo(found, expected, QUADRATURE_AGREEMENT)) return true;
  return confirmedByPieces(
    found,
    CONFIRMING_PIECES.map((count) => piecewiseSum(pieceFormulas(body, a, b, count).map(formulaValue))),
  );
}

export const POINT_RANGE = 4;
export const point = (random: Random): number => Math.round((random() * 2 - 1) * POINT_RANGE * 100) / 100;

export const baseSeed = Number(process.env["INTEG_SEED"] ?? Date.now() % 1_000_000);

/** A body generated from `shapes` is integrated: F' = f at one point, and F(b) − F(a) = INTEGRATE between two. */
export function expectGeneratedIntegral(random: Random, shapes: readonly ((random: Random) => string)[]): void {
  const body = generatedBody(random, shapes);
  const text = integralOf(body);
  assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
  const [a, b] = [point(random), point(random)];
  assert.ok(derivativeMatches(body, text, a), `seed ${baseSeed}: ${body}: F' of ${text} at ${a}`);
  assert.ok(integralMatches(body, text, a, b), `seed ${baseSeed}: ${body}: ${text} on [${a}, ${b}]`);
}
