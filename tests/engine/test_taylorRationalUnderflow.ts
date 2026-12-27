/**
 * TAYLOR's +, −, · and / where a term or coefficient falls below the normal doubles: the plain recurrence keeps it as
 * rounded there, and a later division or a large factor lifts what it lost into normal coefficients. Such coefficients
 * keep their plain value where a bounded series vouches for it and are #NUM! otherwise; coefficients the plain recurrence
 * formed without a loss stand as they were. References: tests/tools/generate_taylor_rational_underflow_reference.py.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { ExprStore } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { taylorCoefficients } from "../../src/engine/functions/taylor-mode.ts";

const VOUCHED = 2 ** -40;
// A reference's scale bounds every term its coefficient sums; a route keeping each term to VOUCHED stays within this.
const AGREEMENT = 2 ** -39;
// One step of the subnormal doubles, more than rounding to them may move a coefficient.
const SUBNORMAL_ROUNDING = 2 ** -1074;
// Most of the drawn formulas have an answer; a route refusing them wholesale must not pass.
const LEAST_ANSWERED_SHARE = 0.9;

const answerOf = (formula: string): CellValue[] => spilledColumnBeside(formula, [[0]]);

/** The names a LAMBDA body read from the worksheet while TAYLOR worked it at x0 to order 1. */
function namesRead(body: string, x0: number, parameters: readonly string[] = ["x"]): string[] {
  const node = parseBody(body, parameters, new ExprStore());
  assert.ok(node !== null, body);
  const read: string[] = [];
  taylorCoefficients(node, { variable: "x", x0, order: 1, constantValue: (text) => (read.push(text), 1) });
  return read;
}

const isNumbers = (values: readonly CellValue[]): values is number[] => values.every((value) => typeof value === "number");

function assertCoefficients(formula: string, expected: readonly number[]): void {
  const got = answerOf(formula);
  assert.ok(isNumbers(got) && got.length === expected.length, `${formula}: ${JSON.stringify(got)}`);
  got.forEach((value, k) => {
    const close = Math.abs(value - (expected[k] ?? Number.NaN)) <= VOUCHED * Math.abs(expected[k] ?? 0);
    assert.ok(close, `${formula} coefficient ${k}: ${value} vs ${expected[k]}`);
  });
}

// A lost term whose bound keeps the plain value within the limit stands.
const ANSWERED: [string, number[]][] = [["=TAYLOR(LAMBDA(x,1E200*((x+3)/(x+3+1E-310*x^2))),0,2)", [1e200, 0, -1e-110 / 3]]];

// x² of (1.13E30 + 1E-180·x²)³ alone: it follows the platform's rounding of 1.13E30³, which differs by an ulp across them.
const cubeAlone = answerOf("=TAYLOR(LAMBDA(x,(1.13E30+1E-180*x^2)^3),0,2)");
const CUBE_X2 = isNumbers(cubeAlone) ? (cubeAlone[2] ?? Number.NaN) : Number.NaN;
// 3·a₀²·a₂, the cube's x² coefficient.
const CUBE_X2_TRUE = 3 * 1.13e30 ** 2 * 1e-180;

// Exact zeros, including those beside a tiny divisor start, and lossless cancellations: the values answered, which for a
// power are its plain values only where they are within 2^−40 of its exact series.
const UNCHANGED: [string, number[]][] = [
  // A correctly rounded subnormal quotient stays what IF compares, though later arithmetic reads its bound.
  ["=TAYLOR(LAMBDA(x,IF((1.5+2^(-52))*2^(-1022)/(3*2^52)>0,x,2*x)),0,2)", [0, 1, 0]],
  // A kept normal value off its bound keeps its plain value, which a power lifts as the plain route does.
  ["=TAYLOR(LAMBDA(x,((1+2^(-41))*2^(-520)*2^(-520)*2^520*2^520)^8*((1-2^(-38))*2^(-520)*2^(-520)*2^520*2^520)*x),0,1)", [0, 1]],
  ["=TAYLOR(LAMBDA(x,POWER((1+2^(-41))*2^(-520)*2^(-520)*2^520*2^520,8)*((1-2^(-38))*2^(-520)*2^(-520)*2^520*2^520)*x),0,1)", [0, 1]],
  // A power's 0 whose weighted term past the doubles meets a 0 is still its own cancellation.
  ["=TAYLOR(LAMBDA(x,(0.5+1E308*x^2)^2*(1+0.1*x-4E307*x^3)),0,3)", [0.25, 0.025, 1e308, 1.2474001934592e291]],
  // A power quotient rounded below the normals only past the order taken leaves the twins' cancellation.
  [
    "=TAYLOR(LAMBDA(x,(2^100+(1+2^(-27))*x^3+2^(-540)*x^4-(1+2^(-26))*2^(-101)*x^6)^2-(2^100+(1+2^(-27))*x^3-(1+2^(-26))*2^(-101)*x^6)^2+x^6*2^(-60)),0,8)",
    [0, 0, 0, 0, 7.044203657368268e-133, 0, 8.673617379884035e-19, 5.556896915114802e-163, 0],
  ],
  [
    "=TAYLOR(LAMBDA(x,(2^100+(1+2^(-27))*x^3+2^(-540)*x^4-(1+2^(-26))*2^(-101)*x^6)^2-(2^100+(1+2^(-27))*x^3-(1+2^(-26))*2^(-101)*x^6)^2+x^6*2^(-60)),0,6)",
    [0, 0, 0, 0, 7.044203657368268e-133, 0, 8.673617379884035e-19],
  ],
  [
    "=TAYLOR(LAMBDA(x,POWER(2^100+(1+2^(-27))*x^3+2^(-540)*x^4-(1+2^(-26))*2^(-101)*x^6,2)-POWER(2^100+(1+2^(-27))*x^3-(1+2^(-26))*2^(-101)*x^6,2)+x^6*2^(-60)),0,8)",
    [0, 0, 0, 0, 7.044203657368268e-133, 0, 8.673617379884035e-19, 5.556896915114802e-163, 0],
  ],
  // A power's recurrence rounds its x⁴ to 0 here; the coefficients before that keep the plain p₀ the constant cancels.
  ["=TAYLOR(LAMBDA(x,(1.13E30+1E-180*x^2)^3-1.13E30^3+1),0,4)", [1, 0, CUBE_X2, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(1.13E30+1E-180*x^2)^3-1.13E30^3+1),0,5)", [1, 0, CUBE_X2, 0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,(1.13E30+1E-180*x^2)^3-1.13E30^3+1),0,6)", [1, 0, CUBE_X2, 0, 0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,POWER(1.13E30+1E-180*x^2,3)-POWER(1.13E30,3)+1),0,4)", [1, 0, CUBE_X2, 0, 0]],
  ["=TAYLOR(LAMBDA(x,POWER(1.13E30+1E-180*x^2,3)-POWER(1.13E30,3)+1),0,5)", [1, 0, CUBE_X2, 0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,POWER(1.13E30+1E-180*x^2,3)-POWER(1.13E30,3)+1),0,6)", [1, 0, CUBE_X2, 0, 0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,x/x),1E-200,2)", [1, 0, 0]],
  ["=TAYLOR(LAMBDA(x,x*x-x*x),1E-200,2)", [0, 0, 0]],
  ["=TAYLOR(LAMBDA(x,((2*x)*3-6*x)+x*x),1E-200,2)", [0, 2e-200, 1]],
  ["=TAYLOR(LAMBDA(x,((x/x)+(1E-180*x))*1E-180),-1E-150,2)", [1e-180, 0, 0]],
  ["=TAYLOR(LAMBDA(x,x^3/(0.5+x)),0,5)", [0, 0, 0, 2, -4, 8]],
  ["=TAYLOR(LAMBDA(x,x^3/(1E-200+x)),0,3)", [0, 0, 0, 1e200]],
  ["=TAYLOR(LAMBDA(x,(1E-300*x)/(1E-200+x)),0,3)", [0, 1e-100, -1e100, 1e300]],
  ["=TAYLOR(LAMBDA(x,(1E300+1E-40*x)/1),0,1)", [1e300, 1e-40]],
  ["=TAYLOR(LAMBDA(x,x^40/(1+1E8*x)),0,40)", [...Array.from({ length: 40 }, () => 0), 1]],
  ["=TAYLOR(LAMBDA(x,1/(1+1E10*x^2)),0,9)", [1, 0, -1e10, 0, 1e20, 0, -1e30, 0, 1e40, 0]],
  ["=TAYLOR(LAMBDA(x,(x*x)/(1+x)),1E-200,1)", [0, 2e-200]],
  ["=TAYLOR(LAMBDA(x,(3E-308+3E-308*x)/(1+x)),0,1)", [3e-308, 0]],
  ["=TAYLOR(LAMBDA(x,(x*x-x*x)+(1E-180*1E-180)*x),1E-200,1)", [0, 0]],
  // The square is worked exactly from SQRT's rounded coefficients, so x³ is their residual, not the formula's exact 0.
  ["=TAYLOR(LAMBDA(x,SINH(4)+(SQRT(4+(x+1.5)^2))^2),0.97,3)", [37.39081719712775, 4.94, 1.0000000000000002, 4.856763555888751e-18]],
  ["=TAYLOR(LAMBDA(x,(1E-110*x+1E-110*x^2-5E-111*x^3)^2),0,4)", [0, 0, 1.0000000000000002e-220, 2.0000000000000004e-220, 0]],
  ["=TAYLOR(LAMBDA(x,(1E-150+2E-8*x-2E134*x^2)^2),0,2)", [1e-300, 4e-158, 4.5627090772550796e-32]],
  ["=TAYLOR(LAMBDA(x,(1E-150+1E-100*x-5E-51*x^2)^2),0,2)", [1e-300, 2e-250, 2.607221766725046e-217]],
  ["=TAYLOR(LAMBDA(x,(1+2*x+2*x^2+2*x^3+2*x^4+2*x^5+x^6)/(1+x+1E-16*(x^2+x^3+x^4+x^5+x^6))),0,6)", [1, 1, 1, 1, 1, 1, 0]],
  ["=TAYLOR(LAMBDA(x,(1+x+1E-18*x^2)^2),0,4)", [1, 2, 1, 2e-18, 1.0000000000000001e-36]],
  // A power from a normal start is checked against its exact series: x² rounded to 0 no longer leaves 4E−298 at x⁵.
  [
    "=TAYLOR(LAMBDA(x,(1E30+1E-209*x+1E60*x*x*x)^5),0,5)",
    [1.0000000000000002e150, 5.000000000000001e-89, 0, 5.0000000000000005e180, 2.0000000000000004e-58, 3.0000000000000003e-297],
  ],
  [
    "=TAYLOR(LAMBDA(x,POWER(1E30+1E-209*x+1E60*x*x*x,5)),0,5)",
    [1.0000000000000002e150, 5.000000000000001e-89, 0, 5.0000000000000005e180, 2.0000000000000004e-58, 3.0000000000000003e-297],
  ],
  [
    "=TAYLOR(LAMBDA(x,(1E30+1E-209*x+1E60*x^3)^5),0,8)",
    [
      1.0000000000000002e150, 5.000000000000001e-89, 0, 5.0000000000000005e180, 2.0000000000000004e-58, 3.0000000000000003e-297, 1e211, 3.0000000000000005e-28,
      3e-267,
    ],
  ],
  [
    "=TAYLOR(LAMBDA(x,(1+2*x+2*x^2+2*x^3+2*x^4+2*x^5+x^6)/(1E300+1E300*x+1E284*(x^2+x^3+x^4+x^5+x^6))),0,6)",
    [1e-300, 1e-300, 1e-300, 1e-300, 1e-300, 1e-300, 0],
  ],
  [
    "=TAYLOR(LAMBDA(x,(1+2*x+2*x^2+2*x^3+2*x^4+2*x^5+x^6)/(1E300+1E300*x+1E284*(x^2+x^3+x^4+x^5+x^6))),0,7)",
    [1e-300, 1e-300, 1e-300, 1e-300, 1e-300, 1e-300, 0, -5e-316],
  ],
  ["=TAYLOR(LAMBDA(x,(2^(-300)+2^(-530)*x-2^(-761)*(1-2^(-50))*x^2)^2),0,2)", [2 ** -600, 2 ** -829, 0]],
  // B is exactly A; a comparison and an exponent read both as the plain route has them.
  ["=TAYLOR(LAMBDA(x,IF(((1+2^(-41))*2^(-520)*2^(-520)*2^520*2^520)<((((1+2^(-41))*2^(-520)*2^(-520)*2^520*2^520)-0.75)+0.75)-2^(-43),2*x,x)),0,1)", [0, 1]],
  [
    "=TAYLOR(LAMBDA(x,(2^400)^(((((1+2^(-41))*2^(-520)*2^(-520)*2^520*2^520)-0.75)+0.75)+(2-((1+2^(-41))*2^(-520)*2^(-520)*2^520*2^520)))*x/2^800),0,1)",
    [0, 1],
  ],
  [
    "=TAYLOR(LAMBDA(x,POWER(2^400,((((1+2^(-41))*2^(-520)*2^(-520)*2^520*2^520)-0.75)+0.75)+(2-((1+2^(-41))*2^(-520)*2^(-520)*2^520*2^520)))*x/2^800),0,1)",
    [0, 1],
  ],
  // The plain route cancels two normal terms to 0 at x⁴, where the exact coefficient is 2^−1080: an ordinary cancellation.
  ["=TAYLOR(LAMBDA(x,(1+2^(-240)*x+2^(-540)*x^2)^2*2^1000),0,4)", [2 ** 1000, 2 ** 761, 2 ** 520, 2 ** 221, 0]],
];

// The bounds are independent, so a cancellation between correlated tiny terms cannot be vouched for.
const REFUSED = [
  // A coefficient the plain route lost to underflow, which the bound shows off, is #NUM!: no value is replaced.
  "=TAYLOR(LAMBDA(x,x*x/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,x^2/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,-(x*x)/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,IF(TRUE,x*x,0)/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,x*x/1E-200),1E-200,2)",
  "=TAYLOR(LAMBDA(x,(x*x)*1E200),1E-200,2)",
  "=TAYLOR(LAMBDA(x,(x*x)^2/(x*x*x)),1E-100,1)",
  "=TAYLOR(LAMBDA(x,1E-300/(1E-150+1E-200*x)),0,2)",
  "=TAYLOR(LAMBDA(x,1E-200/(1E150+1E250*x)),0,1)",
  "=TAYLOR(LAMBDA(x,1E200/(1E-100+(1E-200*x)*1E-200)),0,1)",
  "=TAYLOR(LAMBDA(x,1E-300/(x*x)),1E-160,1)",
  "=TAYLOR(LAMBDA(x,(3E-308*1E-10)*1E10+x),0,1)",
  "=TAYLOR(LAMBDA(x,1E300*((1E-300+x)/3E15)),0,1)",
  "=TAYLOR(LAMBDA(x,(x*x)*(1+1E200*x)),1E-200,1)",
  "=TAYLOR(LAMBDA(x,(1E-200+1E-90*x)/(1E150+1E250*x)),0,1)",
  "=TAYLOR(LAMBDA(x,x^2*1E300),1E-160,1)",
  "=TAYLOR(LAMBDA(x,POWER(x,2)*1E300),1E-160,1)",
  "=TAYLOR(LAMBDA(x,(1E-160+x^3)^2*1E300),0,1)",
  "=TAYLOR(LAMBDA(x,(1E-200+x)^2*1E300),0,1)",
  "=TAYLOR(LAMBDA(x,x^5*2^1000),2^(-215),1)",
  "=TAYLOR(LAMBDA(x,POWER(x,5)*2^1000),2^(-215),1)",
  "=TAYLOR(LAMBDA(x,(x*(1-1E-15))^5*2^1000),2^(-215),1)",
  "=TAYLOR(LAMBDA(x,x^3/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,(2^100+2^(-540)*x)^2*2^800),0,2)",
  "=TAYLOR(LAMBDA(x,(1E30+1E-209*x+1E60*x*x*x)^5*1E100),0,5)",
  "=TAYLOR(LAMBDA(x,POWER(x,3)/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,(2^(-500)+2^(-576)*x)^2*2^1000),0,1)",
  "=TAYLOR(LAMBDA(x,POWER(2^(-500)+2^(-576)*x,2)*2^1000),0,1)",
  "=TAYLOR(LAMBDA(x,(2^(-500)+2^(-576)*(1-2^(-52))*x)^2*2^1000),0,1)",
  "=TAYLOR(LAMBDA(x,(1E100*x+1E-200*x^2)^3),0,5)",
  "=TAYLOR(LAMBDA(x,POWER(1E100*x+1E-200*x^2,3)),0,5)",
  "=TAYLOR(LAMBDA(x,(1E100+1E-150*x+(1E-200*x^2)*1E-200)^2*1E100),0,2)",
  "=TAYLOR(LAMBDA(x,POWER(1E100+1E-150*x+(1E-200*x^2)*1E-200,2)*1E100),0,2)",
  "=TAYLOR(LAMBDA(x,x^IF(TRUE,2,x)/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,x^(1+SIGN(x))/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,POWER(x,IF(TRUE,2,x))/x),1E-200,1)",
  "=TAYLOR(LAMBDA(x,POWER(x,1+SIGN(x))/x),1E-200,1)",
  // A refused value is #NUM! to anything that reads it as a plain double: a function, a comparison, an exponent.
  "=TAYLOR(LAMBDA(x,EXP(x*x/x)),1E-200,1)",
  "=TAYLOR(LAMBDA(x,EXP(-(x*x/x))),1E-200,1)",
  "=TAYLOR(LAMBDA(x,EXP(IF(TRUE,x*x/x,0))),1E-200,1)",
  "=TAYLOR(LAMBDA(x,IF(TRUE,x*x/x,0)),1E-200,1)",
  "=TAYLOR(LAMBDA(x,IF(x*x/x>0,x,2*x)),1E-200,1)",
  "=TAYLOR(LAMBDA(x,2^(x*x/x)),1E-200,1)",
  "=TAYLOR(LAMBDA(x,IF(TRUE,x*x/x,0)*1),1E-200,1)",
  // A power quotient rounded below the normals, read by a later step through a nonzero term, is checked against its
  // bound, which cannot vouch for the twins' cancellation.
  "=TAYLOR(LAMBDA(x,(1E30+1E-180*x+x^3)^3-(1E30+x^3)^3+x^3),0,3)",
  "=TAYLOR(LAMBDA(x,POWER(1E30+1E-180*x+x^3,3)-POWER(1E30+x^3,3)+x^3),0,3)",
  "=TAYLOR(LAMBDA(x,(2^60+2^(-630)*x+2^400*x^3+2^(-930)*x^5)^5-(2^60+2^(-630)*x+2^400*x^3)^5-5*2^(-690)*x^5+2^(-740)*x^5),0,5)",
  // So do twins whose power recurrence rounded a quotient below the normals, where the plain route cancels them.
  "=TAYLOR(LAMBDA(x,(2^100+2^(-540)*x^2+(1+2^(-27))*x^3-(1+2^(-26))*2^(-101)*x^6)^2-(2^100+(1+2^(-27))*x^3-(1+2^(-26))*2^(-101)*x^6)^2+x^6*2^(-60)),0,6)",
  "=TAYLOR(LAMBDA(x,POWER(2^100+2^(-540)*x^2+(1+2^(-27))*x^3-(1+2^(-26))*2^(-101)*x^6,2)-(2^100+(1+2^(-27))*x^3-(1+2^(-26))*2^(-101)*x^6)^2+x^6*2^(-60)),0,6)",
  "=TAYLOR(LAMBDA(x,(2^100+(1+2^(-27))*x^3+2^70*x^5+(1+2^(-27))*x^6-(1+2^(-26))*2^(-100)*x^9+2^(-540)*x^2)^2-(2^100+(1+2^(-27))*x^3+2^70*x^5+(1+2^(-27))*x^6-(1+2^(-26))*2^(-100)*x^9)^2+x^9*2^(-60)),0,9)",
  "=TAYLOR(LAMBDA(x,POWER(2^100+(1+2^(-27))*x^3+2^70*x^5+(1+2^(-27))*x^6-(1+2^(-26))*2^(-100)*x^9+2^(-540)*x^2,2)-(2^100+(1+2^(-27))*x^3+2^70*x^5+(1+2^(-27))*x^6-(1+2^(-26))*2^(-100)*x^9)^2+x^9*2^(-60)),0,9)",
  "=TAYLOR(LAMBDA(x,(1E40+2E-184*x+1E130*x^3+3E-300*x^5)^3-(1E40+1E130*x^3+3E-300*x^5)^3+1E-225*x^5),0,5)",
  "=TAYLOR(LAMBDA(x,POWER(1E40+2E-184*x+1E130*x^3+3E-300*x^5,3)-POWER(1E40+1E130*x^3+3E-300*x^5,3)+1E-225*x^5),0,5)",
  "=TAYLOR(LAMBDA(x,(1E40+1E-192*x+1E130*x^3+3E-300*x^5)^3-(1E40+1E130*x^3+3E-300*x^5)^3+1E-240*x^5),0,5)",
  "=TAYLOR(LAMBDA(x,POWER(1E40+1E-192*x+1E130*x^3+3E-300*x^5,3)-POWER(1E40+1E130*x^3+3E-300*x^5,3)+1E-240*x^5),0,5)",
  // A quotient whose divisor's bound reaches 0 has no bound: nothing reading it is trusted.
  "=TAYLOR(LAMBDA(x,((1E-200*1E-200*1E300)/((1E-160*1E-160-1E-160*1E-160)*1E300+1E-40))*1),0,1)",
  "=TAYLOR(LAMBDA(x,IF(((1E-200*1E-200*1E300)/((1E-160*1E-160-1E-160*1E-160)*1E300+1E-40))*1>0,x,2*x)),0,1)",
  "=TAYLOR(LAMBDA(x,-((1E-200*1E-200*1E300)/((1E-160*1E-160-1E-160*1E-160)*1E300+1E-40))*1),0,1)",
  "=TAYLOR(LAMBDA(x,((1E-200*1E-200*1E300)/((1E-160*1E-160-1E-160*1E-160)*1E300+1E-40))^2),0,1)",
  // A 0th power reads a refused base as a plain value, so it refuses too.
  "=TAYLOR(LAMBDA(x,IF((1/(2^(-100)-2^(-550)*2^(-550)*2^1000))^0,x,2*x)),0,1)",
  "=TAYLOR(LAMBDA(x,(1/(2^(-100)-2^(-550)*2^(-550)*2^1000))^0),0,1)",
  "=TAYLOR(LAMBDA(x,POWER(1/(2^(-100)-2^(-550)*2^(-550)*2^1000),0)),0,1)",
  "=TAYLOR(LAMBDA(x,EXP((2^(-100)-2^(-550)*2^(-550)*2^1000)^0)),0,1)",
  // A quotient read as its bound's centre but held only loosely is not read as exact.
  "=TAYLOR(LAMBDA(x,(((2^(-1030)/(10*2^(-1030)))^64*10^64)^64)^64*x),0,1)",
  // The bound of a power of a power leaves the range the bounded series carry.
  "=TAYLOR(LAMBDA(x,(x^64)^64),1E-200,1)",
  // A kept value off its bound's centre, or held only loosely, is read through the bound, which nested powers widen.
  "=TAYLOR(LAMBDA(x,((((1+2^(-50))*2^(-522)*2^(-522)*2^522*2^522)^64)^64)^64*((1-2^(-32))*2^(-522)*2^(-522)*2^522*2^522)*x),0,1)",
  "=TAYLOR(LAMBDA(x,POWER(POWER(POWER((1+2^(-50))*2^(-522)*2^(-522)*2^522*2^522,64),64),64)*((1-2^(-32))*2^(-522)*2^(-522)*2^522*2^522)*x),0,1)",
  // A tainted twin is read through a bound centred on its true value, the other at its rounding: their roundings no
  // longer cancel.
  "=TAYLOR(LAMBDA(x,(5*2^(-1022)+3*x+3.003*x^2)/(10+10*x)-(3*x+3.003*x^2)/(10+10*x)+1E-20*x^2),0,2)",
  "=TAYLOR(LAMBDA(x,(2^100+2^(-530)*x+1.6*x^3)^2-(2^100+1.6*x^3)^2+x^3),0,3)",
  "=TAYLOR(LAMBDA(x,POWER(2^100+2^(-530)*x+1.6*x^3,2)-POWER(2^100+1.6*x^3,2)+x^3),0,3)",
  "=TAYLOR(LAMBDA(x,((5*2^(-1022)*x+3*x^2)/10-3*x^2/10)*1E20+x^2),0,2)",
  // A kept value off its bound's centre is read through its bound, which nested powers widen.
  "=TAYLOR(LAMBDA(x,(((1+2^(-49))*2^(-520)*2^(-520)*2^520*2^520)^64)^64*((1-2^(-37))*2^(-520)*2^(-520)*2^520*2^520)*x),0,1)",
  "=TAYLOR(LAMBDA(x,POWER(POWER((1+2^(-49))*2^(-520)*2^(-520)*2^520*2^520,64),64)*((1-2^(-37))*2^(-520)*2^(-520)*2^520*2^520)*x),0,1)",
  "=TAYLOR(LAMBDA(x,x*x/x),1E-200,2)",
  "=TAYLOR(LAMBDA(x,x^2/x),1E-200,2)",
  "=TAYLOR(LAMBDA(x,(x*x)/(x+x^2)),1E-200,2)",
  "=TAYLOR(LAMBDA(x,(x*x)/(x*x)),1E-160,1)",
  "=TAYLOR(LAMBDA(x,1E-20/(x*x)),1E-160,1)",
  "=TAYLOR(LAMBDA(x,(x*x-x*x)*1E300),1E-200,1)",
  "=TAYLOR(LAMBDA(x,(x*x-x*x+1E-180*1E-180)*1E300*1E60),1E-170,1)",
  // q₂'s numerator cancels to a subnormal beside the term 1E-215·q₀, which underflowed.
  "=TAYLOR(LAMBDA(x,(3E-284+7E-288*x+6.999999999996999E-304*x^2)/(1E-124+1E-140*x+1E-215*x^2)),0,2)",
  // x²'s exact 2^−1110 rounds to 0 and its bound, about 2^−1109 wide, cannot vouch for it once lifted.
  "=TAYLOR(LAMBDA(x,(2^(-300)+2^(-530)*x-2^(-761)*(1-2^(-50))*x^2)^2*2^1000),0,2)",
  "=TAYLOR(LAMBDA(x,POWER(2^(-300)+2^(-530)*x-2^(-761)*(1-2^(-50))*x^2,2)*2^1000),0,2)",
];

interface ReferenceCase {
  formula: string;
  reference: number[];
  scale: number[];
}

const isNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "formula") === "string" &&
  isNumberList(Reflect.get(value, "reference")) &&
  isNumberList(Reflect.get(value, "scale"));

/** Whether the answer is #NUM!, or every coefficient within the agreement of its scale (and subnormal rounding). */
function agrees({ formula, reference, scale }: ReferenceCase): "answered" | "refused" {
  const got = answerOf(formula);
  if (!isNumbers(got)) {
    assert.deepEqual(got, ["#NUM!"], formula);
    return "refused";
  }
  assert.ok(got.length === reference.length && scale.length === reference.length, `${formula}: ${JSON.stringify(got)}`);
  got.forEach((value, k) => {
    const allowed = AGREEMENT * (scale[k] ?? 0) + SUBNORMAL_ROUNDING;
    assert.ok(Math.abs(value - (reference[k] ?? Number.NaN)) <= allowed, `${formula} coefficient ${k}: ${value} vs ${reference[k]}`);
  });
  return "answered";
}

describe("TAYLOR keeps rational arithmetic from underflow", () => {
  it("answers a lost term whose bound keeps the plain value", () => {
    ANSWERED.forEach(([formula, expected]) => assertCoefficients(formula, expected));
  });

  it("answers the values listed for coefficients the plain recurrence formed without a loss", () => {
    assert.ok(Math.abs(CUBE_X2 - CUBE_X2_TRUE) <= VOUCHED * CUBE_X2_TRUE, `x² of the cube alone: ${CUBE_X2}`);
    UNCHANGED.forEach(([formula, expected]) => assert.deepEqual(answerOf(formula), expected, formula));
  });

  it("is #NUM! where the bounded route cannot vouch for a coefficient", () => {
    REFUSED.forEach((formula) => assert.deepEqual(answerOf(formula), ["#NUM!"], formula));
  });

  it("refuses an IF whose condition is refused before reading either arm", () => {
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,IF(1E-200*1E-200*1E300,x,A1)),1E-200,1)", [["abc"]]), ["#NUM!"]);
  });

  it("reads nothing past a refused value", () => {
    assert.deepEqual(namesRead("IF(1E-200*1E-200*1E300,x,IF(A1,1,2))", 1e-200), []);
    assert.deepEqual(namesRead("IF(x*x/x>A1,x,2*x)", 1e-200), []);
    assert.deepEqual(namesRead("EXP(x*x/x)+A1", 1e-200), ["A1"]);
    assert.deepEqual(namesRead("2^IF(1E-200*1E-200*1E300,x,IF(A1,x,2))", 1e-200), []);
    assert.deepEqual(namesRead("POWER(2,IF(1E-200*1E-200*1E300,x,IF(A1,x,2)))", 1e-200), []);
  });

  it("reads a power's base before its exponent, as the plain route does", () => {
    assert.deepEqual(namesRead("A1^B1", 0), ["A1", "B1"]);
    assert.deepEqual(namesRead("POWER(A1,B1)", 0), ["A1", "B1"]);
    assert.deepEqual(namesRead("A1^(1E-200*1E-200*1E300*1E100)", 0), ["A1"]);
    assert.deepEqual(namesRead("A1^(2+1E-200*1E-200*1E300*1E100)", 0), ["A1"]);
  });

  it("agrees with mpmath on drawn formulas, or is #NUM!", () => {
    const cases = referenceCases("taylor-rational-underflow-reference.json", isReferenceCase);
    const answered = cases.map(agrees).filter((outcome) => outcome === "answered").length;
    assert.ok(answered >= LEAST_ANSWERED_SHARE * cases.length, `answered ${answered} of ${cases.length}`);
  });
});

// Each body at 0 to its order: a quotient coefficient whose step reads no lost coefficient through a term keeps its plain
// value, here a normal-sized cancellation; the true series in the comment.
const QUOTIENT_ANSWERED: [string, number, number[]][] = [
  // (2 − 2)/0.5 at x⁴: the divisor has no odd term to carry the lost x coefficient there.
  ["(1E-200*1E-200*x+x^2+2*x^4)/(0.5+x^2)", 4, [0, 0, 2, 0, 0]],
  // The same read by a sum, which checks only what its vouched operands taint.
  ["(1E-200*1E-200*x+x^2+2*x^4)/(0.5+x^2)+0", 4, [0, 0, 2, 0, 0]],
  // A formula that negates such a quotient reads the quotient's own refusal.
  ["-((x+x^2)/(1+x+1E-200*1E-200*x^2))", 2, [0, -1, 0]],
  // q₀ = 0 absorbs the lost b₂ of Q = (x+x²)/(1+x+1E−400·x²), so Q = x to x², read through a product, a power, a
  // negation and a quotient: (1+x)/(1+x) = 1.
  ["(1+x)/(1-(-POWER(((x+x^2)/(1+x+1E-200*1E-200*x^2))*1,1)/1))", 2, [1, 0, 0]],
  // Main's answer: x³'s plain 0, two roundings below the normal doubles, is checked through the bounds #618 gave it.
  ["(2^-1030+(2^-51+2^-101)*x)/(2+2^-1022*x^2)", 3, [2 ** -1031, 2 ** -52 + 2 ** -102, 0, 0]],
  // The same through a sum, which carries the inner quotient's bound at x as #618 does.
  ["(((2^-1030+(2^-51+5*2^-103)*x)/1)+0)/(2+2^-1022*x^2)", 3, [2 ** -1031, 2 ** -52 + 5 * 2 ** -104, 0, 0]],
  // The same two with decimal literals, a rational subtree whose narrowed checks are read: main's answers.
  [
    "(8.691694759794E-311+(4.440892098500626E-16+3.944304526105059E-31)*x)/(2+2.2250738585072014E-308*x^2)",
    3,
    [4.345847379897e-311, 2.220446049250312e-16, 0, 0],
  ],
  [
    "(((8.691694759794E-311+(4.440892098500626E-16+5*9.860761315262648E-32)*x)/1)+0)/(2+2.2250738585072014E-308*x^2)",
    3,
    [4.345847379897e-311, 2.2204460492503126e-16, 0, 0],
  ],
  // The lost constant, a literal, is read at even indices only, so 1 − 1 at x³ stands.
  ["(8.691694759794E-311+x+x^3)/(1+x^2)", 3, [2 ** -1030, 1, -(2 ** -1030), 0]],
];

// Each body at 0 to its order: a step reading a lost coefficient through a term, or b₀, stays refused.
const QUOTIENT_REFUSED: [string, number][] = [
  // q₃ reads the lost q₁ through 1E300·x², which lifts it to about 1E−100.
  ["(1E-200*1E-200*x)/(1+1E300*x^2)", 3],
  // q₀'s loss reaches q₂ through q₁ (about −1E−450, plain 0), which 1E150 lifts to about 1E−300.
  ["(1E-300*1E-300)/(1+1E150*x)", 2],
  // b₀, 1 plain but 2 in its bound, is read by every step: q₁ is checked though q₀ = 0.
  ["x/(1+2^-550*2^-550*2^1000*2^100)", 1],
  ["x/(1+2.7133285516175262E-166*2.7133285516175262E-166*1.0715086071862673E+301*1.2676506002282294E+30)", 1],
  // A function of an argument that lost x³ hides that loss from b₃, which 2^1000 lifts to −1 at x³.
  ["(2^1000+x+2^-1030*x^2+x^3)/(1+x^2+SIN(2^-550*2^-550*x^3)*2^100)", 3],
  // The same past a sum #618 bounds at x² only, which leaves x³ unbounded and so vouches for it neither way.
  ["(2^1000+x+2^-1030*x^2+x^3)/(1+x^2+SIN(2^-550*2^-550*x^3)*2^100+2^-1030*x^2)", 3],
  // Each hides a loss from b₃ through a node other than +, −, ·, / or a power to a written whole number.
  ["(2^1000+x+2^-1030*x^2+x^3)/(1+x^2+SIN(SIN(2^-550*2^-550*x^3))*2^100)", 3],
  ["(1+x+2^-1030*x^2+x^3)/((1+x^3)^IF(2^-550*2^-550,2,1))", 3],
  ["(1+x+2^-1030*x^2+x^3)/POWER(1+x^3,IF(2^-550*2^-550,2,1))", 3],
  ["(2^1000+x+2^-1030*x^2+x^3)/(1+x^2+SIN(2^-550*2^-550*x^3)*(2^-550*2^-550)*2^1000*2^200)", 3],
  ["(2^1000+x+2^-1030*x^2+x^3)/(1+x^2+(ATAN(2^-400*x)-2^-400*x)*2^200)", 3],
  // A comparison is outside the grammar, so a formula holding one reads #618's refusals.
  ["(1E-200*1E-200*x+x^2+2*x^4)/(0.5+x^2)+(1E-200*1E-200=0)", 4],
  // A power past the bounded ones, and a formula that is an IF or a computed power, read with #618's refusals.
  ["(1+x+8.691694759794E-311*x^2+x^3)/(1+x^2+(1E-6)^65*1E200*1E190*x^3)", 3],
  ["(1+x+8.691694759794E-311*x^2+x^3)/(1+x^2+POWER(1E-6,65)*1E200*1E190*x^3)", 3],
  ["(1+x+8.691694759794E-311*x^2+x^3)/(1+x^2+(1E-7)^55.5*1E200*1E188*x^3)", 3],
  ["((x^2+x^3)/(1+x+1E-200*1E-200*x^2))^IF(1E-200*1E-200,2,1)", 3],
  ["IF(1E-200*1E-200,1,(x^2+x^3)/(1+x+1E-200*1E-200*x^2))", 3],
  ["-IF(1E-200*1E-200,1,(x^2+x^3)/(1+x+1E-200*1E-200*x^2))", 3],
  // So any other node is checked as #618 checks it: conservative, these series are exact. 2^(−1030) is such a power.
  ["SIN(2^-1023*x+x^2+2*x^4)/(0.5+x^2)", 4],
  ["(2^(-1030)+x+x^3)/(1+x^2)", 3],
  // b₀ = 1 + 0·(1/(2^−100 − 2^−100)) has no bound: that quotient is no number.
  ["x/(1+x*(1/(2^(-100)-2^(-550)*2^(-550)*2^1000)))", 1],
  // The square's x² coefficient is a rounded 0 (about 1E−400), which 1E300 lifts to about 1E−100.
  ["(1+1E-200*(x+x^2)/(1+x+1E-200*1E-200*x^2))^2*1E300", 2],
  // Plain q₀ and b₁ are both 0 but lost (about 1E−400 and 1E200): neither absorbs the other, and q₁ is −1E−200.
  ["(1E-200*1E-200)/(1+1E-200*1E-200*1E300*1E300*x)", 1],
  // q₀ = 0 does not absorb b₂, whose bound, about e^−1453000, leaves the range the bounds carry: conservative.
  ["x/(1+(x*EXP(-726500+x))^2)", 2],
  // The same inside the grammar: b₂'s uncertainty is infinite, so q₀ = 0 does not absorb it.
  ["x/(1+(x*((1E-200)^64)^16)^2)", 2],
  // q₁'s bound, near 2^−1048707, leaves the range the bounds carry, so b₁ = 0 does not absorb it at q₂.
  ["(((1E-154)^64)^32*x)/1E300", 2],
  // A strict reader sees #618's refusal of the quotient: EXP would lift its lost x coefficient to about 1.5E−27.
  ["EXP(700+(2^-550*2^-550*x+x^2+2*x^4)/(0.5+x^2))", 4],
  ["EXP(700+(1E-200*1E-200*x+x^2+2*x^4)/(0.5+x^2))", 4],
  // A consumer reads the quotient through the bounds #618 gave it, as on main: conservative, the plain series is exact.
  ["((2^-1054+(2^-58+2^-94)*x+2^-1046*x^2+(2^-57+2^-94)*x^3+2^-1022*x^4)/(0.5+1*x^2+2^-1013*x^4))/(3+2^-1002*x^3)", 4],
  [
    "((5.180654E-318+(3.469446951953614E-18+5.048709793414476E-29)*x+1.32624737E-315*x^2+(6.938893903907228E-18+5.048709793414476E-29)*x^3+2.2250738585072014E-308*x^4)/(0.5+1*x^2+1.1392378155556871E-305*x^4))/(3+2.3331590462580472E-302*x^3)",
    4,
  ],
  // b₃ lost 2^−1100·x³, which 2^100 lifts to 2^−1000 and q₀ = 2^1000 to −1 at x³.
  ["(1.0715086071862673E+301+x+8.691694759794E-311*x^2+x^3)/(1+x^2+2.7133285516175262E-166*2.7133285516175262E-166*x^3*1.2676506002282294E+30)", 3],
];

describe("TAYLOR's quotient reads a loss only through the terms of its steps (#802)", () => {
  QUOTIENT_ANSWERED.forEach(([body, order, expected]) => {
    it(`answers ${body}`, () => assert.deepEqual(spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]), expected));
  });

  QUOTIENT_REFUSED.forEach(([body, order]) => {
    it(`refuses ${body}`, () => assert.deepEqual(spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]), ["#NUM!"]));
  });

  it("reads a cell and its 0th to 64th powers as inputs it sees, as the bounded power takes those", () => {
    const quotientOver = (power: number): string => `=TAYLOR(LAMBDA(x,(1E-200*1E-200*x+x^2+2*x^4)/(A1^${power}/2+x^2)),0,4)`;
    assert.deepEqual(spilledColumnBeside(quotientOver(0), [[1]]), [0, 0, 2, 0, 0]);
    assert.deepEqual(spilledColumnBeside(quotientOver(64), [[1]]), [0, 0, 2, 0, 0]);
    assert.deepEqual(spilledColumnBeside(quotientOver(65), [[1]]), ["#NUM!"]);
  });
});

// Each body at 0 to its order: a product coefficient whose terms read no lost coefficient keeps its plain value, here a
// normal-sized cancellation; the true series in the comment.
const PRODUCT_ANSWERED: [string, number, number[]][] = [
  // 6 − 6 at x²: the constant factors have no x term to carry the lost x coefficient there.
  ["(1E-200*1E-200*x+x^2)*2*3-6*x^2", 2, [0, 0, 0]],
  ["3*(2*(1E-200*1E-200*x+x^2))-6*x^2", 2, [0, 0, 0]],
  // The same read by a sum, which checks only what its vouched operands taint.
  ["(1E-200*1E-200*x+x^2)*2*3-6*x^2+0", 2, [0, 0, 0]],
  // 2^−1024 is below the normal doubles but exact, and 6 lifts it to a normal 1.5·2^−1022.
  ["((0.5^64)^16*x+x^2)*2*3-6*x^2", 2, [0, 6 * 2 ** -1024, 0]],
  // x² of the first product forms a term below the normal doubles, about 6E−400, which rounds to 0 as the plain route does.
  ["((1E-200*x)*(1E-200*x)+x^3)*2*3-6*x^3", 3, [0, 0, 0, 0]],
  // A product reads what a quotient vouches for: its x⁴, 2 − 2, reads no loss, so 2 times it stands.
  ["((1E-200*1E-200*x+x^2+2*x^4)/(0.5+x^2))*2", 4, [0, 0, 4, 0, 0]],
];

// Each body at 0 to its order: a step reading a lost coefficient through a term, or losing a term itself, stays refused.
const PRODUCT_REFUSED: [string, number][] = [
  // x² reads the lost x coefficient through 1E300·x: about 1E−100.
  ["(1E-200*1E-200*x)*(1+1E300*x)", 2],
  // Both plain constants are 0 but lost (about 1E−400 and 1E200): neither absorbs the other, and the product is 1E−200.
  ["(1E-200*1E-200)*(1E-200*1E-200*1E300*1E300)", 2],
  // 0 does not absorb a factor with no bound: 1/(1E−200 − 1E−200) is no number.
  ["0*(1/(1E-200-1E-200*1E-200*1E200))", 1],
  // The lost x coefficient, about 1E−100, is lifted to about 6E−100 and read at x.
  ["(1E-200*1E-200*1E300*x+x^2)*2*3-6*x^2", 2],
  // x² loses its own term, about 1E−400, which 1E300 lifts to about 1E−100.
  ["(1E-200*x)*(1E-200*x)*1E300", 2],
  // x³ reads the lost x² coefficient through x: about 2E−100.
  ["(x+1E-200*1E-200*x^2)*(x+1E-200*1E-200*x^2)*1E300", 4],
  // Outside the grammar, so read with #618's refusals: conservative, the series is 0, 6·2^−1023, 0.
  ["SIN(2^-1023*x+x^2)*2*3-6*x^2", 2],
  // SIN's x⁵, about −2E−41 where it is about −5E−41, lost its paired cosine's x²: the function keeps the formula out.
  ["((1E-200*1E-200+x)*2*3-6*x)+SIN(1E-170*x+1E300*x^3)", 5],
];

describe("TAYLOR's product reads a loss only through the terms of its steps (#802)", () => {
  PRODUCT_ANSWERED.forEach(([body, order, expected]) => {
    it(`answers ${body}`, () => assert.deepEqual(spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]), expected));
  });

  PRODUCT_REFUSED.forEach(([body, order]) => {
    it(`refuses ${body}`, () => assert.deepEqual(spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]), ["#NUM!"]));
  });
});

// Each body at 0 to its order: a whole power's coefficient whose terms read no lost coefficient keeps its plain value;
// the true series in the comment.
const NESTED_SQUARE = [1, 0, 0, 0.20000000000000004, 0, 0.6, 0.010000000000000004, 0, 0.06000000000000001, 0, 0.09, 0, 2, 0];
const POWER_ANSWERED: [string, number, number[]][] = [
  // 1 − 0.5·2 + … at x⁴ reads the lost x³ only through 2·a₁·a₃, and a₁ = 0.
  ["(1+x^2-0.5*x^4+1E-200*1E-200*x^3)^2", 4, [1, 0, 2, 0, 0]],
  ["POWER(1+x^2-0.5*x^4+1E-200*1E-200*x^3,2)", 4, [1, 0, 2, 0, 0]],
  ["(1+x^2-0.5*x^4+1E-200*1E-200*x^5)^5", 8, [1, 0, 5, 0, 7.5, 0, 0, 0, -7.5]],
  // 2^−1023 is below the normal doubles but exact, and the square lifts it to 2^−1022 at x³.
  ["(1+x^2-0.5*x^4+(0.5^64)^16*2*x^3)^2", 4, [1, 0, 2, 2 ** -1022, 0]],
  // From a start of 0, by repeated squaring: x⁶ is 2·(−0.5) + 1 + 2·a₂·a₄, and a₂ = 0.
  ["(x+x^3-0.5*x^5+(0.5^64)^16*2*x^4)^2", 6, [0, 0, 1, 0, 2, 2 ** -1022, 0]],
  ["(x+x^3-0.5*x^5+1E-200*1E-200*x^4)^2", 6, [0, 0, 1, 0, 2, 0, 0]],
  // The cube's x⁴, 3E−330, rounds to 0, and its x⁵ does not read it: 3E60 − 3E60 + 1. #618 refused it from x⁴ on.
  ["(1E30+1E-180*x^2+x^5)^3-(1E30+x^5)^3+x^5", 5, [0, 0, 3e-120, 0, 0, 1]],
  ["POWER(1E30+1E-180*x^2+x^5,3)-POWER(1E30+x^5,3)+x^5", 5, [0, 0, 3e-120, 0, 0, 1]],
  // The base's x² is vouched for, so #835's prefix checks nothing; the underflowing a₁² must not add a check.
  ["(1+1E-200*x+(1E-200*1E-200+x)*2*x-2*x^2)^2", 2, [1, 2e-200, 0]],
  ["POWER(1+1E-200*x+(1E-200*1E-200+x)*2*x-2*x^2,2)", 2, [1, 2e-200, 0]],
  // The square's x⁵ is proved 0 by the check the narrowed reading skips; the sum must still read it as exact.
  ["(1E30+1E-170*x+x^3)^2+((1E-200*1E-200+x)*2*x^4-2*x^5)", 5, [1.0000000000000001e60, 2e-140, 0, 2e30, 2e-170, 0]],
  ["POWER(1E30+1E-170*x+x^3,2)+((1E-200*1E-200+x)*2*x^4-2*x^5)", 5, [1.0000000000000001e60, 2e-140, 0, 2e30, 2e-170, 0]],
  // The inner cube vouches for x¹² anew, so both of the square's readings skip x¹³; #618's reading still proves it 0.
  ["(1+0.1*x^3+0.3*x^5+(x^4+1E-160*x^6)^3)^2+((1E-200*1E-200+x)*2*x^12-2*x^13)", 13, NESTED_SQUARE],
  ["POWER(1+0.1*x^3+0.3*x^5+POWER(x^4+1E-160*x^6,3),2)+((1E-200*1E-200+x)*2*x^12-2*x^13)", 13, NESTED_SQUARE],
  // Miller's slope reads the subnormal p₀ and stands within 2^−40, but only through its bound.
  ["(2E-156+x)^2", 1, [4e-312, 3.999999999998802e-156]],
];

// Each body at 0 to its order: a step reading a lost coefficient through a term, or losing a value itself, stays refused.
const POWER_REFUSED: [string, number][] = [
  // p₀ = 1E−400 rounds to 0, so 2·a₁·p₀ reads a lost a₁ (about 1E−100) through a 0 that is no exact one: x is 2E−300.
  ["(1E-200+1E-200*1E-200*1E300*x)^2", 1],
  ["(1E-200+1E-200*1E-200*1E300*x)^2", 2],
  // A product of the repeated squaring loses its own term, about 3E−200·x⁵·1E100, which later steps read.
  ["(1E100*x+1E-200*x^2)^3", 5],
  // The lost x³ (about 2E−400 at x³ of the square) lifted by 1E300.
  ["(1+x^2-0.5*x^4+1E-200*1E-200*x^3)^2*1E300", 4],
  ["(1+1E-200*1E-200*x)^2*1E300", 2],
  ["(x+1E-200*1E-200*x^2)^2*1E300", 4],
  // a₀ = 0 does not absorb a₂, which has no bound: 1/(1E−200 − 1E−200) is no number.
  ["(x+x^2*(1/(1E-200-1E-200*1E-200*1E200)))^2", 2],
  // a₀ = 0 does not absorb a₂, whose bound leaves the range the bounds carry: conservative, the series is 0, 0, 1.
  ["(x+(x*((1E-200)^64)^16)^2)^2", 2],
  // Every product of the square is normal, but their x² sum, −2^−1070, is a subnormal the square loses itself.
  ["(1+(0.5^51)^10*x-(0.5^64)^15*0.5^61*(1+0.5^50)*x^2)^2", 2],
  // The first square's x⁴ cancels to 0 and its x⁸ loses (1E−200)²: a cancelled 0 does not absorb it at x¹².
  ["(x+x^2-0.5*x^3+1E-200*x^4)^4-0.0625*x^12", 12],
  // Miller's slope, 2·(a₀²)·a₁/a₀ with a₀² subnormal, is off 2·a₀ by far more than its rounding; the difference lifts it.
  ["((2E-156+x)^2-2*2E-156*x)*1E168", 1],
  ["(POWER(2E-156+x,2)-2*2E-156*x)*1E168", 1],
  // Outside the grammar, so read with #618's refusals: conservative, both series are exact (#802's examples).
  ["(1+x^2-0.5*x^4+SIN(2^-1023*x^3))^2", 4],
  ["(x+x^3-0.5*x^5+SIN(2^-1023*x^4))^2", 6],
];

describe("TAYLOR's whole power reads a loss only through the terms of its steps (#802)", () => {
  POWER_ANSWERED.forEach(([body, order, expected]) => {
    it(`answers ${body}`, () => assert.deepEqual(spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]), expected));
  });

  POWER_REFUSED.forEach(([body, order]) => {
    it(`refuses ${body}`, () => assert.deepEqual(spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]), ["#NUM!"]));
  });
});
