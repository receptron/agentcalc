// INTEG.TEXT's by-parts sum for a polynomial times EXP, SIN, COS, SINH or COSH, written nested where the expanded sum
// would need a coefficient past 10^15 (symbolic-integral-nested-parts.ts): the text, its value against INTEGRATE, and
// the limits it keeps.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { integralMatches, integralOf } from "./symbolicIntegralChecks.ts";

/** ∫xⁿ·EXP(x) nested: xⁿ·EXP(x) − n·(xⁿ⁻¹·EXP(x) − (n − 1)·(…)). */
const nestedExp = (n: number): string => {
  if (n === 0) return "EXP(x)";
  const power = n === 1 ? "x" : `x^${n}`;
  return n === 1 ? `${power}*EXP(x) - EXP(x)` : `${power}*EXP(x) - ${n}*(${nestedExp(n - 1)})`;
};

describe("INTEG.TEXT's by-parts sum where its expanded coefficients would pass 10^15", () => {
  it("nests the sum monomial by monomial, so each number written is a coefficient of p, i/a or ±1/a", () => {
    // 18! is past 10^15, and the engine reads a written number to 15 digits, so the expanded sum is not written.
    assert.equal(integralOf("x^18*EXP(x)"), nestedExp(18));
    assert.equal(integralOf("x^3*EXP(x)"), "x^3*EXP(x) - 3*x^2*EXP(x) + 6*x*EXP(x) - 6*EXP(x)");
    assert.ok(String(integralOf("x^20*SIN(x)")).startsWith("-(x^20*COS(x)) - 20*(-(x^19*SIN(x)) - 19*(x^18*COS(x) - 18*("));
    assert.ok(String(integralOf("x^19*EXP(x/3)")).startsWith("3*(x^19*EXP(x/3)) - 57*(3*(x^18*EXP(x/3)) - 54*("));
    // The denominator of 1/a² is past 10^15 here and that of 1/a is not; with the constant 100000001 in front the expanded text is kept.
    assert.equal(integralOf("x*EXP(100000001*x)"), "1/100000001*(x*EXP(100000001*x)) - 1/100000001*(1/100000001*EXP(100000001*x))");
  });

  it("agrees with INTEGRATE where the integrand dominates the terms' rounding", () => {
    [
      ["x^19*EXP(x)", 5, 6],
      ["x^20*COS(x/2)", 30, 31],
      ["(x^25 - 3*x)*COSH(x + 1)", 6, 7],
      ["x^30*SIN(x)^2", 9, 10],
      ["x^50*SINH(x)", 30, 31],
      // Both monomials matter on this interval, so a dropped one is caught.
      ["(2*x^2-3)*SIN(2-100000001*x/100000000)", 0, 1],
    ].forEach(([body, a, b]) => assert.ok(integralMatches(String(body), String(integralOf(String(body))), Number(a), Number(b)), String(body)));
  });

  it("leaves #N/A for a degree past 50 and for the EXP, SINH or COSH times SIN or COS rule, whose sum does not nest", () => {
    ["x^51*COS(x)", "x^30*EXP(x)*SIN(x)", "x^30*SIN(x)*SINH(x)"].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });
});
