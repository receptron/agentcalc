// Generated ratios for INTEG.TEXT's suites, and whether the exact ratio cancels a zero of its divisor.

import { exactFraction, type Fraction } from "../../src/engine/functions/rational-math.ts";
import { polyDerivative, polyDivide, polyGcd, polyMultiply, trim } from "../../src/engine/functions/rational-polynomial-math.ts";
import { SMALL } from "./symbolicIntegralChecks.ts";
import { pick, type Random } from "./seededRandom.ts";

// Generated ratios: a polynomial over a product of linear and quadratic factors, each as its coefficients from x⁰ up.
const written = (coefficients: readonly number[]): string =>
  coefficients.length === 2 ? `(x - ${-(coefficients[0] ?? 0)})` : `(x^2 + ${coefficients[1] ?? 0}*x + ${coefficients[0] ?? 0})`;
const factor = (random: Random): number[] => (random() < 0.5 ? [-pick(random, SMALL), 1] : [pick(random, [1, 2, 3, 5]), pick(random, SMALL), 1]);
/** The top as `polynomial` draws and writes it, (c·x^d + b·x + a), with its exact coefficients. */
function drawnTop(random: Random): { text: string; top: Fraction[] } {
  const [lead, degree, slope, constant] = [pick(random, SMALL), pick(random, [1, 2, 3]), pick(random, SMALL), pick(random, SMALL)];
  const top = Array.from({ length: degree + 1 }, (_, k) => (k === degree ? lead : 0) + (k === 1 ? slope : 0) + (k === 0 ? constant : 0));
  return { text: `((${lead})*x^${degree} + (${slope})*x + (${constant}))`, top: trim(top.map(exactFraction)) };
}
const degreeOf = (p: readonly Fraction[]): number => p.length - 1;
/** Whether the divisor reduced by its common factor with the top has lost a zero of one of the drawn factors. */
function losesAZero(top: Fraction[], factors: readonly Fraction[][]): boolean {
  const divisor = factors.reduce((product, f) => polyMultiply(product, f), [exactFraction(1)]);
  const reduced = polyDivide(divisor, polyGcd(top, divisor)).quotient;
  return factors.some((f) => {
    const zeros = polyDivide(f, polyGcd(f, polyDerivative(f))).quotient;
    return degreeOf(polyGcd(zeros, reduced)) < degreeOf(zeros);
  });
}
export function rationalBody(random: Random): { body: string; cancels: boolean } {
  const { text, top } = drawnTop(random);
  const factors = Array.from({ length: 1 + Math.floor(random() * 3) }, () => factor(random));
  return {
    body: `${text}/(${factors.map(written).join("*")})`,
    cancels: losesAZero(
      top,
      factors.map((f) => f.map(exactFraction)),
    ),
  };
}
