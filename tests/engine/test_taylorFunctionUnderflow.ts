/**
 * TAYLOR of a function whose coefficient is below the normal doubles, read by a later large factor (#737): the function
 * rightly answers 0 or a subnormal there, and a consumer that lifts it keeps its plain answer only within the function's
 * scaled bound, so it answers #NUM! where that lift would be wrong. A structural zero, which the scaled route shows exact,
 * stays exact.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionView, hasBoundedRoute, ROUTE_GENERATIONS } from "../../src/engine/functions/taylor-function-bounds.ts";
import { boundedQuotientSeries } from "../../src/engine/functions/taylor-rational-bounds.ts";
import { exact, rounded, type Bounded } from "../../src/engine/functions/rangeKeptRecurrence.ts";
import { recoveryPowerSeries, reducedPowerStart, viewPowerSeries } from "../../src/engine/functions/taylor-power-start-math.ts";
import { scaledOf } from "../../src/engine/functions/exact-residual-math.ts";
import { plainValue, type ScaledNumber } from "../../src/engine/functions/scaledNumber.ts";
import { expSeries, sineCosine } from "../../src/engine/functions/taylor-series-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { ExprStore } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { taylorCoefficients } from "../../src/engine/functions/taylor-mode.ts";

const LIMIT = 2 ** -40;
const NUM = ["#NUM!"];
const LARGE = 1e300;

const answerOf = (body: string, order: number): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]);
const factorial = (k: number): number => Array.from({ length: k }, (_, i) => i + 1).reduce((product, i) => product * i, 1);
const isNear = (value: unknown, expected: number): boolean => typeof value === "number" && Math.abs(value - expected) <= LIMIT * Math.abs(expected);

/** The names a LAMBDA body read from the worksheet while TAYLOR worked it at 0 to order 1. */
function namesRead(body: string): string[] {
  const node = parseBody(body, ["x"], new ExprStore());
  assert.ok(node !== null, body);
  const read: string[] = [];
  taylorCoefficients(node, { variable: "x", x0: 0, order: 1, constantValue: (text) => (read.push(text), 1) });
  return read;
}

/** Checks an answer against a function's known coefficients times LARGE: exact zeros exactly, the rest within the limit. */
function assertLifted(body: string, coefficients: readonly number[]): void {
  const answer = answerOf(body, coefficients.length - 1);
  assert.equal(answer.length, coefficients.length, `${body}: ${JSON.stringify(answer)}`);
  coefficients.forEach((coefficient, k) => {
    const message = `${body} at k = ${k}: ${JSON.stringify(answer[k])}`;
    assert.ok(coefficient === 0 ? answer[k] === 0 : isNear(answer[k], LARGE * coefficient), message);
  });
}

describe("TAYLOR of a function's coefficient below the normal doubles, lifted by a later factor (#737)", () => {
  // The issue's four formulas: each answered a wrong 0 for a coefficient whose true value is a normal double.
  ["1E300*EXP(-800+x)", "1E300*SIN(1E-200*x)", "1E300*LN(1+1E-200*x)", "1E300*LN(1E-100+1E-250*x)"].forEach((body, i) => {
    it(`refuses ${body}`, () => assert.deepEqual(answerOf(body, [1, 3, 2, 3][i] ?? 0), NUM));
  });

  it("refuses the lift whichever side or operation reads the function", () => {
    ["EXP(-800+x)*1E300", "EXP(-800+x)/1E-300", "1E300*SIN(1E-200*x)+1", "SINH(1E-200*x)*1E300", "COSH(1E-200*x)*1E300", "COS(1E-200*x)*1E300"].forEach(
      (body) => assert.deepEqual(answerOf(body, 3), NUM, body),
    );
  });

  // The cosine partner's x² underflowed, and the large x³ term lifted that loss into a bound that excludes 0 at x⁵.
  it("refuses a lost coefficient whose bound reaches normal sizes but excludes 0", () =>
    assert.deepEqual(answerOf("1E300*SIN(2^-550*x+5*2^200*x^3+2^-900*x^5)", 5), NUM));

  // A 0 from a cancellation of normal-sized terms holds the recurrence's own rounding, which stands as on main.
  it("keeps a zero from a cancellation", () => {
    assert.equal(answerOf("1E300*LN(4E-100+4E-100*x+2E-100*x^2)", 3)[2], 0);
    assert.equal(answerOf("EXP(LN(3+x^2))*EXP(25)", 3)[3], 0);
  });

  it("refuses a lifted subnormal coefficient", () => assert.deepEqual(answerOf("1E300*EXP(-745+x)", 1), NUM));

  it("keeps structural zeros exact", () => {
    const sine = [0, 1, 0, -1 / 6, 0, 1 / 120, 0];
    assertLifted("1E300*SIN(x)", sine);
    assertLifted(
      "1E300*COS(x)",
      sine.map((_, k) => (k % 2 === 0 ? (-1) ** (k / 2) / factorial(k) : 0)),
    );
    assertLifted(
      "1E300*SINH(x)",
      sine.map((_, k) => (k % 2 === 1 ? 1 / factorial(k) : 0)),
    );
    assertLifted(
      "1E300*COSH(x)",
      sine.map((_, k) => (k % 2 === 0 ? 1 / factorial(k) : 0)),
    );
    assertLifted("1E300*EXP(1)", [Math.E, 0, 0, 0, 0]);
    assertLifted("1E300*LN(2)", [Math.LN2, 0, 0, 0]);
  });

  it("keeps a coefficient past the scaled route's range, which no lift by doubles brings back", () => {
    assert.deepEqual(answerOf("1E300*EXP(-1E6)", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("1E300*EXP(-1E6+x)", 2), [0, 0, 0]);
  });

  // e^(−709) is below the normal doubles, so the call's view carries it; the bound keeps the lifted plain answer.
  it("keeps a lift the bound vouches for", () => {
    const answer = answerOf("1E300*EXP(-709+x)", 1);
    assert.equal(answer.length, 2, JSON.stringify(answer));
    assert.ok(
      answer.every((value) => isNear(value, 1e300 * Math.exp(-709))),
      JSON.stringify(answer),
    );
  });

  // Main's reading, every call's coefficients taken as exact, refused this product; the function's bound alone would not.
  it("keeps every refusal the plain reading makes", () => assert.deepEqual(answerOf("EXP(-744.2+x)*(0.65+0.65*x)", 1), NUM));
});

describe("TAYLOR's guard reading a function's lost coefficient through other nodes (#737)", () => {
  it("refuses the lift through every node that forwards or forms its view", () => {
    ["(EXP(-800+x)+0)", "(EXP(-800+x)-0)", "IF(1,EXP(-800+x),0)", "(-EXP(-800+x))", "EXP(-800+x)^1", "POWER(EXP(-800+x),1)"].forEach((call) =>
      assert.deepEqual(answerOf(`1E300*${call}`, 1), NUM, call),
    );
  });

  // A call's bound carries its route's allowance, so a near cancellation against it, by an equal call or a normal
  // operand, is refused: conservative, as the guard's bounds hold no correlation.
  // The route's radius for a coefficient its own recurrence nearly cancelled is too wide to vouch for it, so a consumer
  // refuses it even where it changes nothing: conservative.
  it("refuses a near cancellation inside a function once a consumer reads it", () => {
    const call = "EXP(2^-500*x-(2^-1001-2^-1040)*x^2)";
    assert.deepEqual(answerOf(call, 2), [1, 2 ** -500, 2 ** -1040]);
    assert.deepEqual(answerOf(`${call}+0`, 2), NUM);
  });

  it("refuses a whole power whose carried relative bound repeated squaring widens", () => {
    assert.deepEqual(answerOf("(SIN(2^-1023)*2^1023)^64", 1), [1, 0]);
    assert.deepEqual(answerOf("((SIN(2^-1023)*2^1023)^64)^64", 1), NUM);
  });

  // A refused IF condition makes the IF an error, so a comparison answers its leftmost error, as main does for a refused
  // operation in the same place.
  it("orders errors around a refused condition as for a refused operation", () => {
    const answerBeside = (body: string): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,1)`, [["text"]]);
    const arm = ",1E-200*1E-200*1E300,0)";
    assert.deepEqual(answerBeside(`A1=IF(1E300*(1E-200*1E-200*x)+1${arm}`), ["#VALUE!"]);
    assert.deepEqual(answerBeside(`A1=IF(1E300*EXP(-800+x)+1${arm}`), ["#VALUE!"]);
  });

  it("refuses a consumer's cancellation of two lost coefficients", () => {
    assert.deepEqual(answerOf("EXP(-709+x)-EXP(-709+x)", 1), NUM);
    assert.deepEqual(answerOf("SIN(1E-308*x)+SIN(-1E-308*x)", 1), NUM);
    assert.deepEqual(answerOf("2^-1022-SIN(2^-1022-2^-1042+x)", 1), NUM);
  });

  // A carried bound is carried however small: a quotient's steps, or a chain of factors, can lift it from any depth.
  it("refuses a lift from deep below the doubles", () => {
    assert.deepEqual(answerOf("EXP(-5800)/(1E-300+x)", 7), NUM);
    assert.deepEqual(answerOf("EXP(-5800+x)*1E300*1E300*1E300*1E300*1E300*1E300*1E300*1E300", 1), NUM);
  });

  // Where a product or whole power of a carried bound leaves the exponent range the bounded steps take in, it is refused:
  // conservative, as the true coefficients here round to 0.
  it("refuses a carried bound whose products leave the bounded range", () => {
    ["1*EXP(-726500+1E-200*x)", "EXP(-400000+x)^4", "1*(EXP(-400000+x)^2)", "(EXP(-800+x)^64)^64"].forEach((body) =>
      assert.deepEqual(answerOf(body, 1), NUM, body),
    );
  });

  it("does not evaluate an IF's left-out arm for a call's view", () => {
    assert.deepEqual(namesRead("1+IF(0,EXP(A1+x))"), []);
    assert.deepEqual(namesRead("1+IF(1,EXP(A1+x))"), ["A1"]);
  });

  // e^(−745) is a subnormal with few digits; its plain product with the factor kept those few as if exact.
});

describe("TAYLOR keeping a function's lost coefficient its own route bounds (#737)", () => {
  // Each route's sign and parity decide these; the circular and hyperbolic recurrences differ in both.
  [
    ["1*SINH(2^-350*x)", 3, 2 ** -1050 / 6],
    ["1*SIN(2^-350*x)", 3, -(2 ** -1050) / 6],
    ["1*COSH(2^-525*x)", 2, 2 ** -1051],
    ["1*COS(2^-525*x)", 2, -(2 ** -1051)],
  ].forEach(([body, order, last]) => {
    it(`keeps ${String(body)}'s subnormal coefficient`, () => assert.deepEqual(answerOf(String(body), Number(order)).at(-1), last));
  });

  // A product taints every coefficient from its first tainted operand index on: #618's prefix rule, left to #802.
  it("refuses an independent cancellation after two products, and keeps it after one", () => {
    assert.deepEqual(answerOf("SIN(2^-1023*x+x^2)*2*3-6*x^2", 2), NUM);
    assert.deepEqual(answerOf("SIN(2^-1023*x+x^2)*6-6*x^2", 2), [0, 2 ** -1023 * 6, 0]);
  });
});

describe("TAYLOR of LOG and LOG10, bounded from their logarithms' quotient (#737)", () => {
  it("refuses a lifted lost coefficient of the default, an explicit and a varying base", () =>
    [
      ["1E300*LOG10(1+1E-200*x)", 2],
      ["1E300*LOG(1+1E-200*x)", 2],
      // ln 0.5 < 0: the reciprocal of a negative divisor.
      ["1E300*LOG(1+1E-200*x,0.5)", 2],
      // The loss is wholly in the base: x² is 1E−100·(1/(8 ln 2) + 1/(4 ln² 2)).
      ["1E300*LOG(2,2+1E-200*x)", 2],
    ].forEach(([body, order]) => assert.deepEqual(answerOf(String(body), Number(order)), NUM, String(body))));

  // x is 1E−296/(1E24·ln 10), a subnormal with too few digits.
  it("refuses a lifted subnormal", () => assert.deepEqual(answerOf("1E300*LOG10(1E24+1E-296*x)", 1), NUM));

  it("keeps structural zeros and a quotient that is identically 1", () => {
    assert.deepEqual(answerOf("1E300*LOG10(1+1E-200*x^2)", 3), [0, 0, (1e300 / Math.LN10) * 1e-200, 0]);
    assert.deepEqual(answerOf("1E300*LOG(2+x,2+x)", 2), [1e300, 0, 0]);
  });

  it("keeps the unlifted call, whose lost x² is below the doubles", () => assert.deepEqual(answerOf("LOG10(1+1E-200*x)", 2), [0, 1e-200 / Math.LN10, 0]));

  // The two routes' bounds together vouch for the sum's x, but the earlier routes alone refuse it, and that refusal stays.
  it("keeps the refusal the earlier routes make", () =>
    assert.deepEqual(answerOf("1E300*(LN(1E24+2.964393875047479E-300*x)+LOG10(1E24+4.55051276429812E-300*x))", 1), NUM));
});

describe("TAYLOR of TAN, COT, SEC and CSC, bounded from the sine and cosine quotient (#737)", () => {
  it("refuses a lifted lost coefficient of each", () =>
    // TAN is odd at 0, so its first lost coefficient there is x³.
    [
      ["1E300*TAN(1E-200*x)", 3],
      ["1E300*TAN(-0.7+1E-200*x)", 2],
      ["1E300*COT(1+1E-200*x)", 2],
      ["1E300*SEC(1E-200*x)", 2],
      ["1E300*CSC(1+1E-200*x)", 2],
    ].forEach(([body, order]) => assert.deepEqual(answerOf(String(body), Number(order)), NUM, String(body))));

  // x is the subnormal product's −cot 2·csc 2 multiple, a subnormal with too few digits.
  it("refuses a lifted subnormal", () => assert.deepEqual(answerOf("1E300*CSC(2+(1E-160*1E-160)*x)", 1), NUM));

  it("keeps structural zeros, a cancellation of equal calls and the unlifted call", () => {
    assert.deepEqual(answerOf("1E300*TAN(1E-200*x^2)", 3), [0, 0, 1e100, 0]);
    assert.deepEqual(answerOf("1E300*SEC(1E-200*x^2)", 3), [1e300, 0, 0, 0]);
    assert.deepEqual(answerOf("1E300*(TAN(1+x)-TAN(1+x))", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("TAN(1+1E-200*x)", 2), [Math.tan(1), 3.425518820814759e-200, 0]);
  });

  // The circular, not the hyperbolic, pair, and each quotient's own numerator, bound x within half a subnormal step.
  it("keeps a subnormal its bound holds", () => {
    assert.deepEqual(answerOf("1*TAN(1+(1E-160*1E-160)*x)", 1), [Math.tan(1), 3.4254e-320]);
    assert.deepEqual(answerOf("1*COT(1+5*2^-1074*x)", 1), [1 / Math.tan(1), -7 * Number.MIN_VALUE]);
    assert.deepEqual(answerOf("1*CSC(1+3*2^-1074*x)", 1), [1 / Math.sin(1), -2 * Number.MIN_VALUE]);
  });

  // Only the reading with the logarithms' routes and not TAN's refuses this lift, and that refusal stays.
  it("keeps the refusal the logarithms' generation makes", () =>
    assert.deepEqual(answerOf("1E280*(LOG10(1E24+1.30709196936574E-299*x)+TAN(1+2*2^-1074*x))", 1), NUM));
});

describe("TAYLOR of SQRT, bounded by Miller's recurrence (#737)", () => {
  it("refuses a lifted lost coefficient", () => assert.deepEqual(answerOf("1E300*SQRT(1+1E-200*x)", 2), NUM));

  it("keeps structural zeros, a cancellation of equal calls, the unlifted call and a subnormal its bound holds", () => {
    assert.deepEqual(answerOf("1E300*SQRT(4+1E-200*x^2)", 3), [2e300, 0, 2.5e99, 0]);
    assert.deepEqual(answerOf("1E300*(SQRT(2+x)-SQRT(2+x))", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("SQRT(1+1E-200*x)", 2), [1, 5e-201, 0]);
    assert.deepEqual(answerOf("1*SQRT(4+(1E-160*1E-160)*x)", 1), [2, 2.5e-321]);
  });

  it("refuses a lifted nonzero subnormal its bound does not hold", () => assert.deepEqual(answerOf("1E300*SQRT(1+1E-159*x)", 2), NUM));

  // SQRT keeps the root recovery's start and weights, so a refusal its wider start made stays.
  it("keeps the refusal its start's width makes", () => assert.deepEqual(answerOf("1E300*SQRT(4+2182800000002*2^-1074*x)", 1), NUM));

  // Only the reading with TAN's route and not SQRT's refuses this lift, and that refusal stays.
  it("keeps the refusal the circular quotients' generation makes", () =>
    assert.deepEqual(answerOf("1E280*(TAN(1+2*2^-1074*x)+SQRT(1E36+1.47194367588695E-306*x))", 1), NUM));
});

describe("TAYLOR of a constant power, bounded by Miller's recurrence (#737)", () => {
  it("refuses a lifted lost coefficient of a power the rational bounds do not take, written either way", () =>
    ["1E300*(1+1E-200*x)^0.25", "1E300*POWER(1+1E-200*x,0.25)", "1E300*(1+1E-200*x)^-1", "1E300*(1+1E-200*x)^70"].forEach((body) =>
      assert.deepEqual(answerOf(body, 2), NUM, body),
    ));

  it("keeps structural zeros, a cancellation of equal powers, the unlifted power and a subnormal its bound holds", () => {
    assert.deepEqual(answerOf("1E300*(4+1E-200*x^2)^0.5", 3), [2e300, 0, 2.5e99, 0]);
    assert.deepEqual(answerOf("1E300*((2+x)^0.5-(2+x)^0.5)", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("(1+1E-200*x)^-1", 2), [1, -1e-200, 0]);
    assert.deepEqual(answerOf("1*POWER(4+(1E-160*1E-160)*x,-1.5)", 1), [0.125, -4.7e-322]);
  });

  // e^(m·ln f₀) alone passes the doubles here; the start is carried scaled instead, so the lost start is refused.
  it("refuses a lifted start whose exponential alone would pass the doubles", () =>
    ["1E300*(1.5+x)^-2000", "1E300*POWER(0.75+x,2800)"].forEach((body) => assert.deepEqual(answerOf(body, 1), NUM, body)));

  // The view normalises the mantissa near 1, so a base near 1 to a large exponent is not cut off by its split alone.
  it("refuses a lifted start of a base near 1 to a large exponent, written either way", () =>
    ["1E300*(0.99951171875+x)^1536000", "1E300*POWER(0.99951171875+x,1536000)"].forEach((body) => assert.deepEqual(answerOf(body, 1), NUM, body)));

  it("keeps a large power whose start is held, an exact power of two, and a small exponent's exact weight", () => {
    assert.deepEqual(answerOf("1*(2+x)^-1060", 1), [8.095e-320, -4.290229e-317]);
    assert.deepEqual(answerOf("1*(3+x)^-660", 1), [1.258843915e-315, -2.76945661345e-313]);
    assert.deepEqual(answerOf("1E300*(0.75+x)^2465", 1), [1.0617304197213297e-8, 0.00003489553979484104]);
    assert.deepEqual(answerOf("1E300*(1+2^-1010*x)^0.0001220703125", 1), [1e300, 1.1125369292536007e-8]);
    assert.deepEqual(answerOf("1E300*(1+2^-1010*x)^-0.0001220703125", 1), [1e300, -1.1125369292536007e-8]);
  });

  it("refuses a huge exponent's lifted loss, whether its weights or its start pass the doubles", () => {
    ["1E300*(1+2^-1074*x)^(2^1000)", "1E300*POWER(1+2^-1074*x,2^1000)"].forEach((body) => assert.deepEqual(answerOf(body, 15), NUM, body));
    assert.deepEqual(answerOf("1E300*(1+2^-1074*x)^(2^1000)", 1), [1e300, 5.2939559203393774e277]);
    assert.deepEqual(answerOf("1*(1+2^-1074*x)^(2^1000)", 16).slice(-3), [1.5e-323, 0, 0]);
  });

  // The power view fails closed: past its carried exponents it vouches for nothing, so even a right 0 is refused here.
  it("refuses a coefficient it cannot bound, by design", () => {
    assert.deepEqual(answerOf("1*(2+x)^-3000000", 1), NUM);
    assert.deepEqual(answerOf("1*(1.5+2^-1074*x)^(2^1000)", 1), NUM);
  });

  it("keeps every coefficient that is exactly a single double exact past the recurrence's rounding", () => {
    assert.deepEqual(answerOf("1E300*((2+x)^-1060-1023*2^-1070)", 1), [7.905050333459945e-23, -4.290228916975381e-17]);
    assert.deepEqual(answerOf("1E300*((2+x)^-1060-2^-1060)", 1), [0, -4.290228916975381e-17]);
    assert.deepEqual(answerOf("1E300*((1+2^-1010*x)^0.0001220703125-1023*2^-1033*x)", 1), [1e300, 1.0864618449742195e-11]);
    ["1E300*((9*2^-700+x)^1.5-863*2^-1055)", "1E300*(POWER(9*2^-700+x,1.5)-863*2^-1055)"].forEach((body) =>
      assert.deepEqual(answerOf(body, 1), [2.590326893268155e-18, 1.962067894275756e195], body),
    );
    ["1E300*((1+2^-1010*x^2)^0.0001220703125-1023*2^-1033*x^2)", "1E300*(POWER(1+2^-1010*x^2,0.0001220703125)-1023*2^-1033*x^2)"].forEach((body) =>
      assert.deepEqual(answerOf(body, 2), [1e300, 0, 1.0864618449742195e-11], body),
    );
    assert.deepEqual(answerOf("1E300*((1+2^-530*x)^-1-1023*2^-1070*x^2)", 2), [1e300, -2.8451311993408993e140, 7.905050333459945e-23]);
  });

  it("leaves a constant base's power as an input double, exact subnormal powers included", () => {
    assert.deepEqual(answerOf("1E300*(2^-1060-1023*2^-1070)", 1), [7.905050333459945e-23, 0]);
    assert.deepEqual(answerOf("1E300*(2^-1060-2^-1060)", 1), [0, 0]);
    assert.deepEqual(answerOf("1E300*2^-1060+x", 1), [8.094771541462984e-20, 1]);
  });
});

describe("TAYLOR of ATAN and ATANH, bounded as the integral of a′/(1 ± a²) (#737)", () => {
  it("refuses a lifted lost coefficient of each", () =>
    [
      ["1E300*ATAN(1E-200*x)", 3],
      ["1E300*ATAN(1+1E-200*x)", 2],
      ["1E300*ATANH(1E-200*x)", 3],
      ["1E300*ATANH(0.5+1E-200*x)", 2],
      ["1E300*ATANH(1-2^-53+1E-200*x)", 2],
      ["1E300*ATANH(-1+2^-53+1E-200*x)", 2],
    ].forEach(([body, order]) => assert.deepEqual(answerOf(String(body), Number(order)), NUM, String(body))));

  it("keeps structural zeros, a cancellation of equal calls, the unlifted call and a subnormal its bound holds", () => {
    assert.deepEqual(answerOf("1E300*ATAN(1E-200*x^2)", 4), [0, 0, 1e100, 0, 0]);
    assert.deepEqual(answerOf("1E300*(ATAN(2+x)-ATAN(2+x))", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("ATAN(1+1E-200*x)", 2), [Math.atan(1), 5e-201, 0]);
    assert.deepEqual(answerOf("1*ATAN(1+(1E-160*1E-160)*x)", 1), [Math.atan(1), 5e-321]);
    assert.deepEqual(answerOf("1*ATAN(1+(1E-160*1E-160)*x^2)", 2), [Math.atan(1), 0, 5e-321]);
    assert.deepEqual(answerOf("1*ATANH(0.5+(1E-160*1E-160)*x)", 1), [Math.atanh(0.5), 1.3335e-320]);
    assert.deepEqual(answerOf("1*ATAN(2^-1060+x)", 1), [2 ** -1060, 1]);
  });
});

describe("TAYLOR of ASIN, ACOS, ASINH and ACOSH, bounded as the integral of ±a′/√(±1 ± a²) (#737)", () => {
  it("refuses a lifted lost coefficient at 0, away from it, near an endpoint and where a² passes the doubles", () =>
    [
      ["1E300*ASIN(1E-120*x)", 3],
      ["1E300*ACOS(1E-120*x)", 3],
      ["1E300*ASINH(1E-120*x)", 3],
      ["1E300*ASIN(0.5+1E-200*x)", 2],
      ["1E300*ACOS(0.5+1E-200*x)", 2],
      ["1E300*ASINH(0.5+1E-200*x)", 2],
      ["1E300*ACOSH(2+1E-200*x)", 2],
      ["1E300*ASINH(1E20+1E-300*x)", 1],
      ["1E300*ACOSH(1E20+1E-300*x)", 1],
      ["1E300*ASIN(1-2^-53+1E-200*x)", 2],
      ["1E300*ACOSH(1+2^-52+1E-200*x)", 2],
      ["1E300*ASINH(1E200+1E-200*x)", 1],
    ].forEach(([body, order]) => assert.deepEqual(answerOf(String(body), Number(order)), NUM, String(body))));

  it("keeps the unlifted call, structural zeros, a cancellation of equal calls and subnormals the bound holds", () => {
    assert.deepEqual(answerOf("ASIN(0.5+1E-200*x)", 2), [0.5235987755982989, 1.1547005383792515e-200, 0]);
    assert.deepEqual(answerOf("ACOSH(2+1E-200*x)", 2), [1.3169578969248166, 5.7735026918962574e-201, 0]);
    assert.deepEqual(answerOf("1E300*ASIN(1E-200*x^2)", 4), [0, 0, 1e100, 0, 0]);
    assert.deepEqual(answerOf("1E300*ACOS(1E-200*x^2)", 4), [1.5707963267948966e300, 0, -1e100, 0, 0]);
    assert.deepEqual(answerOf("1E300*ASINH(1E-200*x^2)", 4), [0, 0, 1e100, 0, 0]);
    assert.deepEqual(answerOf("1E300*ACOSH(2+1E-200*x^2)", 3), [1.3169578969248166e300, 0, 5.773502691896257e99, 0]);
    assert.deepEqual(answerOf("1E300*ASIN(1E-310*x)", 1), [0, 9.999999999999969e-11]);
    assert.deepEqual(answerOf("1E300*ACOS(1E-310*x)", 1), [1.5707963267948966e300, -9.999999999999969e-11]);
    assert.deepEqual(answerOf("1E300*ASINH(1E-310*x)", 1), [0, 9.999999999999969e-11]);
    assert.deepEqual(answerOf("1E300*ACOSH(2+1E-310*x)", 1), [1.3169578969248166e300, 5.7735026918961294e-11]);
    assert.deepEqual(answerOf("1E300*(ASIN(0.5+x)-ASIN(0.5+x))", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("1*ASIN(0.5+1.6E-160*x)", 2), [0.5235987755982989, 1.8475208614068025e-160, 9.85e-321]);
    assert.deepEqual(answerOf("1*ASINH(0.5+1.6E-160*x)", 3), [0.48121182505960347, 1.4310835055998655e-160, -4.58e-321, 0]);
    assert.deepEqual(answerOf("1*ACOSH(2+1.6E-160*x)", 2), [1.3169578969248166, 9.237604307034013e-161, -4.926e-321]);
  });

  it("keeps the refusals at an endpoint and outside the domain", () =>
    ["ASIN(1+x)", "ACOS(-1+x)", "ACOSH(1+x)", "ACOSH(1E200+x)"].forEach((body) => assert.deepEqual(answerOf(body, 1), NUM, body)));
});

describe("TAYLOR of TANH, bounded by t′ = a′·sech² from a scaled slope (#737)", () => {
  it("refuses a lifted lost coefficient, at 0, away from it and where the slope is below the doubles", () =>
    [
      ["1E300*TANH(1E-120*x)", 3],
      ["1E300*TANH(0.5+1E-200*x)", 2],
      ["1E300*TANH(20+1E-307*x)", 1],
      ["1E300*TANH(370+x)", 1],
      ["1E300*TANH(400+x)", 1],
      ["1E300*TANH(-400+x)", 1],
      ["1E300*TANH(400+x^2)", 2],
      ["1E300*TANH(720+1E100*x)", 1],
    ].forEach(([body, order]) => assert.deepEqual(answerOf(String(body), Number(order)), NUM, String(body))));

  it("keeps the unlifted call, structural zeros, a cancellation of equal calls and what the slope's bound holds", () => {
    assert.deepEqual(answerOf("TANH(400+x)", 1), [1, 0]);
    assert.deepEqual(answerOf("TANH(0.5+1E-200*x)", 2), [0.46211715726000974, 7.864477329658937e-201, 0]);
    assert.deepEqual(answerOf("1E300*TANH(400+x^2)", 1), [1e300, 0]);
    assert.deepEqual(answerOf("1E300*TANH(1E-200*x^2)", 4), [0, 0, 9.99999999999978e99, 0, 0]);
    assert.deepEqual(answerOf("1E300*TANH(1E-310*x)", 1), [0, 9.999999999999969e-11]);
    assert.deepEqual(answerOf("1E300*TANH(1E-310+x)", 1), [9.999999999999969e-11, 1e300]);
    assert.deepEqual(answerOf("1E300*TANH(400+1E39*x)", 1), [1e300, 1.4671498336710343e-8]);
    assert.deepEqual(answerOf("1E300*TANH(750+x)", 1), [1e300, 0]);
    assert.deepEqual(answerOf("1E300*(TANH(x)-TANH(x))", 1), [0, 0]);
    assert.deepEqual(answerOf("1*TANH(0.5+1.6E-160*x)", 3), [0.46211715726000974, 1.2583163727454714e-160, -9.303e-321, 0]);
  });
});

describe("boundedQuotientSeries", () => {
  it("carries the divisor's rounding into the quotient, and is null where the divisor's bound reaches 0", () => {
    const radiusOver = (divisor: Bounded): number => plainValue((boundedQuotientSeries([exact(1)], [divisor]) ?? [])[0]?.uncertainty ?? scaledOf(0));
    const [fromRounded, fromExact] = [radiusOver(rounded(scaledOf(Math.LN10), Number.EPSILON)), radiusOver(exact(Math.LN10))];
    // The quotient's own rounding gives the exact divisor a radius too; the rounded one's must add its relative ε.
    const SLACK = 1 - 2 ** -20;
    assert.ok(fromRounded - fromExact >= (Number.EPSILON / Math.LN10) * SLACK, `${fromRounded} ${fromExact}`);
    assert.equal(boundedQuotientSeries([exact(1)], [{ value: scaledOf(1), uncertainty: scaledOf(1) }]), null);
    assert.equal(boundedQuotientSeries([exact(1)], [exact(0)]), null);
  });
});

describe("hasBoundedRoute", () => {
  // calledView asks this before evaluating a call's arguments, so an IF's left-out arm is never evaluated for a view.
  it("names the rules with a bounded route, and no other call", () => {
    const routed = [
      "EXP",
      "LN",
      "SIN",
      "COS",
      "SINH",
      "COSH",
      "LOG",
      "LOG10",
      "TAN",
      "COT",
      "SEC",
      "CSC",
      "SQRT",
      "POWER",
      "ATAN",
      "ATANH",
      "ASIN",
      "ACOS",
      "ASINH",
      "ACOSH",
      "TANH",
    ];
    assert.deepEqual(routed.filter(hasBoundedRoute), routed);
    assert.deepEqual(["IF", "ABS", "SIGN", "toString", "constructor"].filter(hasBoundedRoute), []);
  });

  // Every generation is a reading of its own: dropping one would drop the refusals only it makes.
  it("reads each generation of routes on its own, each extending the one before by the next family", () => {
    ROUTE_GENERATIONS.forEach((routes, g) => {
      assert.deepEqual(routes.filter(hasBoundedRoute), routes);
      assert.deepEqual(routes.slice(0, ROUTE_GENERATIONS[g - 1]?.length ?? 0), ROUTE_GENERATIONS[g - 1] ?? []);
    });
    const added = ROUTE_GENERATIONS.map((routes, g) => routes.slice(ROUTE_GENERATIONS[g - 1]?.length ?? 0));
    assert.deepEqual(added, [
      ["EXP", "LN", "SIN", "COS", "SINH", "COSH"],
      ["LOG", "LOG10"],
      ["TAN", "COT", "SEC", "CSC"],
      ["SQRT"],
      ["POWER"],
      ["ATAN", "ATANH"],
      ["ASIN", "ACOS", "ASINH", "ACOSH"],
      ["TANH"],
    ]);
  });

  it("gives functionView no rule for an inherited name", () =>
    ["toString", "constructor", "__proto__"].forEach((name) => assert.equal(functionView(name, [[1, 0]], [1, 0]), null, name)));
});

describe("functionView", () => {
  it("is null for a rule with no bounded route, a call of another arity or a series with nothing below the normal doubles", () => {
    assert.equal(functionView("ABS", [[0, 1, 0]], [0, 1, 0]), null);
    assert.equal(functionView("EXP", [], [1, 0]), null);
    assert.equal(
      functionView(
        "EXP",
        [
          [0, 1],
          [0, 1],
        ],
        [1, 1],
      ),
      null,
    );
    assert.equal(functionView("EXP", [[1, 1]], [Math.E, Math.E]), null);
  });

  it("is null where an input is no finite number or LN is not defined", () => {
    assert.equal(functionView("EXP", [[Number.NaN, 1]], [0, 0]), null);
    assert.equal(functionView("LN", [[-1, 1]], [0, 0]), null);
    assert.equal(functionView("LN", [[0, 1]], [0, 0]), null);
  });

  it("trusts a structural zero and a normal coefficient, and bounds a lost one", () => {
    const view = functionView("SIN", [[0, 1e-200, 0, 0]], [0, 1e-200, 0, 0]);
    assert.ok(view !== null);
    assert.deepEqual(view.trusted, [true, true, true, false]);
    const bounds = view.bounds();
    assert.deepEqual(
      bounds.slice(0, 3).map(({ value }) => plainValue(value)),
      [0, 1e-200, 0],
    );
    assert.equal(bounds[3]?.value.mantissa === 0, false);
  });

  it("bounds a 0 whose bound reaches normal sizes but excludes 0", () => {
    const a = [0, 2 ** -550, 0, 5 * 2 ** 200, 0, 2 ** -900];
    const plain = sineCosine(a, false).sine;
    assert.equal(plain[5], 0);
    assert.equal(functionView("SIN", [a], plain)?.trusted[5], false);
  });

  // An exact cancellation below the normal doubles is bounded too: the route cannot tell it from underflow.
  it("bounds a 0 whose bound lies wholly below the normal doubles, though it holds 0", () => {
    const a = [0, 2 ** -500, -(2 ** -1001)];
    const plain = expSeries(a);
    assert.equal(plain[2], 0);
    assert.equal(functionView("EXP", [a], plain)?.trusted[2], false);
  });

  it("trusts a 0 whose bound holds 0 at normal sizes", () => {
    assert.deepEqual(functionView("LN", [[4e-100, 4e-100, 2e-100]], [Math.log(4e-100), 1, 0])?.trusted, [true, true, true]);
  });

  it("bounds a subnormal coefficient and trusts one the route cannot bound", () => {
    assert.deepEqual(functionView("EXP", [[-745, 1]], [Math.exp(-745), Math.exp(-745)])?.trusted, [false, false]);
    assert.deepEqual(functionView("EXP", [[-1e6, 1]], [0, 0])?.trusted, [true, true]);
  });

  it("is null for EXP whose start is past the exact reduction", () => {
    assert.equal(functionView("EXP", [[-2e6, 1]], [0, 0]), null);
  });
});

describe("functionView of TAN, COT, SEC and CSC", () => {
  it("takes one argument only, and is null where the divisor's bound reaches 0", () => {
    const [a, plain] = [
      [1, 1e-200, 0],
      [1, 0, 0],
    ];
    ["TAN", "COT", "SEC", "CSC"].forEach((name) => {
      assert.ok(functionView(name, [a], plain) !== null, name);
      assert.equal(functionView(name, [a, a], plain), null, name);
    });
    assert.equal(functionView("COT", [[0, 1, 0]], plain), null);
    assert.equal(functionView("CSC", [[0, 1, 0]], plain), null);
  });
});

describe("functionView of SQRT", () => {
  it("takes one argument only, and is null where a₀ is not above 0", () => {
    assert.ok(functionView("SQRT", [[1, 1e-200, 0]], [1, 5e-201, 0]) !== null);
    assert.equal(
      functionView(
        "SQRT",
        [
          [1, 1e-200, 0],
          [1, 0, 0],
        ],
        [1, 5e-201, 0],
      ),
      null,
    );
    assert.equal(functionView("SQRT", [[0, 1e-200, 0]], [0, 0, 0]), null);
  });

  // The view's power route has a tighter start and weights; SQRT keeps the recovery's, so no older refusal is lost.
  it("bounds the root by the root recovery's start and weights", () => {
    const a = [1.9, 3, 1.5, 0.25];
    const recovery = recoveryPowerSeries(a, 1 / 2);
    const view = viewPowerSeries(a, 1 / 2);
    assert.notDeepEqual(recovery, view);
    assert.deepEqual(functionView("SQRT", [a], [0, 0, 0, 0])?.bounds(), recovery);
  });
});

describe("functionView of POWER", () => {
  it("takes a varying base and an exponent constant to the order kept, and is null where a₀ is not above 0", () => {
    const [a, plain] = [
      [1, 1e-200, 0],
      [1, 2.5e-201, 0],
    ];
    assert.ok(functionView("POWER", [a, [0.25, 0, 0]], plain) !== null);
    assert.equal(functionView("POWER", [a, [0.25, 1, 0]], plain), null);
    assert.equal(functionView("POWER", [a], plain), null);
    assert.equal(functionView("POWER", [a, [0.25, 0, 0], [1, 0, 0]], plain), null);
    assert.equal(
      functionView(
        "POWER",
        [
          [2, 0, 0],
          [-1080, 0, 0],
        ],
        [0, 0, 0],
      ),
      null,
    );
    assert.equal(
      functionView(
        "POWER",
        [
          [0, 1e-200, 0],
          [0.25, 0, 0],
        ],
        [0, 0, 0],
      ),
      null,
    );
  });
});

describe("functionView of ATAN and ATANH", () => {
  it("takes one argument only, and is null where ATANH's start is no finite number", () => {
    assert.ok(functionView("ATAN", [[1, 1e-200, 0]], [Math.atan(1), 5e-201, 0]) !== null);
    assert.equal(
      functionView(
        "ATAN",
        [
          [1, 1e-200, 0],
          [1, 0, 0],
        ],
        [Math.atan(1), 5e-201, 0],
      ),
      null,
    );
    assert.equal(functionView("ATANH", [[1, 1e-200, 0]], [0, 0, 0]), null);
    assert.equal(functionView("ATANH", [[2, 1]], [0, 0]), null);
  });

  it("bounds a subnormal start by the worksheet's value and its rounding, not as exact", () =>
    ["ATAN", "ATANH"].forEach((name) => {
      const a = [2 ** -1060, 1];
      const view = functionView(name, [a], a);
      const [start] = view?.bounds() ?? [];
      assert.equal(view?.trusted[0], false, name);
      const inUnitsOf = (power: number, scaled: ScaledNumber | undefined): number => (scaled ? scaled.mantissa * 2 ** (scaled.exponent - power) : NaN);
      assert.deepEqual([inUnitsOf(-1060, start?.value), inUnitsOf(-1110, start?.uncertainty)], [1, 1], name);
    }));
});

describe("functionView of ASIN, ACOS, ASINH and ACOSH", () => {
  it("takes one argument only, and is null at an endpoint or outside the domain", () => {
    assert.ok(functionView("ASIN", [[0.5, 1e-200, 0]], [Math.asin(0.5), 1.1547005383792515e-200, 0]) !== null);
    assert.equal(
      functionView(
        "ASIN",
        [
          [0.5, 1e-200, 0],
          [1, 0, 0],
        ],
        [Math.asin(0.5), 1.1547005383792515e-200, 0],
      ),
      null,
    );
    assert.equal(functionView("ASIN", [[1, 1e-200, 0]], [Math.PI / 2, 0, 0]), null);
    assert.equal(functionView("ACOSH", [[1, 1e-200, 0]], [0, 0, 0]), null);
    assert.equal(functionView("ACOSH", [[0.5, 1e-200, 0]], [0, 0, 0]), null);
  });

  // The radicand's rounding, the root's and the quotient's each widen the slope's bound.
  it("carries the root's rounding into the slope's bound", () => {
    const SLACK = 1 - 2 ** -20;
    const ROUNDINGS_CARRIED = 8;
    const bound = functionView("ASIN", [[0.5, 1e-310, 0]], [0, 0, 0])?.bounds()[1];
    const relative =
      bound === undefined ? 0 : (bound.uncertainty.mantissa * 2 ** (bound.uncertainty.exponent - bound.value.exponent)) / Math.abs(bound.value.mantissa);
    assert.ok(relative >= ROUNDINGS_CARRIED * Number.EPSILON * SLACK, String(relative));
  });

  it("bounds ACOS's lost coefficient below 0, as its slope runs", () => {
    const view = functionView("ACOS", [[0, 1e-310]], [Math.PI / 2, 0]);
    const bound = view?.bounds()[1];
    assert.ok(view !== null && view.trusted[1] === false && bound !== undefined && bound.value.mantissa < 0);
  });
});

describe("functionView of TANH", () => {
  it("bounds the slope above 0 at both saturations, and is null past EXP's range or for another arity", () => {
    [400, -400].forEach((a0) => {
      const bound = functionView("TANH", [[a0, 1]], [Math.sign(a0), 0])?.bounds()[1];
      assert.ok(bound !== undefined && bound.value.mantissa > 0, String(a0));
    });
    assert.equal(functionView("TANH", [[1e10, 1]], [1, 0]), null);
    assert.equal(
      functionView(
        "TANH",
        [
          [0.5, 1e-310],
          [1, 0],
        ],
        [Math.tanh(0.5), 0],
      ),
      null,
    );
  });
});

describe("functionView of LOG and LOG10", () => {
  it("takes LOG of one or two arguments and LOG10 of one only", () => {
    const [a, plain] = [
      [1, 1e-200, 0],
      [0, 4.3429448190325175e-201, 0],
    ];
    assert.ok(functionView("LOG", [a], plain) !== null);
    assert.ok(functionView("LOG", [a, [10, 0, 0]], plain) !== null);
    assert.ok(functionView("LOG10", [a], plain) !== null);
    assert.equal(functionView("LOG10", [a, [10, 0, 0]], plain), null);
    assert.equal(functionView("LOG", [a, [10, 0, 0], [10, 0, 0]], plain), null);
    assert.equal(functionView("LOG", [], plain), null);
  });

  it("is null for LOG where either logarithm is not defined or the base's logarithm reaches 0", () => {
    assert.equal(
      functionView(
        "LOG",
        [
          [-1, 1, 0],
          [10, 0, 0],
        ],
        [0, 0, 0],
      ),
      null,
    );
    assert.equal(
      functionView(
        "LOG",
        [
          [2, 1, 0],
          [0, 1, 0],
        ],
        [0, 0, 0],
      ),
      null,
    );
    assert.equal(
      functionView(
        "LOG",
        [
          [2, 1, 0],
          [1, 0, 0],
        ],
        [0, 0, 0],
      ),
      null,
    );
  });

  it("bounds LOG10's lost coefficient as the base's rounded logarithm leaves it", () => {
    const view = functionView("LOG10", [[1, 1e-200, 0]], [0, 4.3429448190325175e-201, 0]);
    assert.deepEqual(view?.trusted, [true, true, false]);
    const lost = view?.bounds()[2];
    // x² is −1E−400/(2 ln 10), read here lifted by 2^SHIFT out of the doubles' range.
    const SHIFT = 1000;
    const lifted = lost === undefined ? Number.NaN : plainValue({ ...lost.value, exponent: lost.value.exponent + SHIFT });
    assert.ok(isNear(lifted, (-1e-100 / (2 * Math.LN10)) * (1e-300 * 2 ** SHIFT)), String(lifted));
  });
});

describe("TAYLOR's power view, certified from exact rationals", () => {
  it("rounds a coefficient once from exact rationals where the start, or its square, is an exact quotient", () => {
    const bothSpellings = (base: string, exponent: string, rest: string): string[] => [
      `1E300*((${base})^${exponent}${rest})`,
      `1E300*(POWER(${base},${exponent})${rest})`,
    ];
    const lifted = (bodies: string[], expected: number[]): void => bodies.forEach((body) => assert.deepEqual(answerOf(body, 1), expected, body));
    lifted(bothSpellings("3+9*2^-1030*x", "-1", "+1023*2^-1040*x"), [3.3333333333333335e299, -8.48798316386109e-14]);
    lifted(bothSpellings("1+(1-2^-30)*2^-1030*x", "(1+2^-30)", "-1023*2^-1040*x"), [1e300, 8.48798316386109e-14]);
    lifted(bothSpellings("1+2^-29+(1+2^-30)*2^-1029*x", "0.5", "-1023*2^-1040*x"), [1.0000000009313226e300, 8.48798316386109e-14]);
    lifted(bothSpellings("1+(1-2^-30)*2^-1030*x", "(1+2^-30)", "-(2^-1030-2^-1041)*x"), [1e300, 4.243991581930545e-14]);
    lifted(bothSpellings("1+2^-29+(1+2^-30)*2^-1029*x", "0.5", "-(2^-1030-2^-1041)*x"), [1.0000000009313226e300, 4.243991581930545e-14]);
    const atMantissa = (power: string): string[] => [
      `2^1000*${power.replace("POWER(", "(").replace(/,(.*)\)$/, ")^$1")}-(1.5*2^-30-17*2^-45)*x`,
      `2^1000*${power}-(1.5*2^-30-17*2^-45)*x`,
    ];
    lifted(atMantissa("POWER(1+1.5*(1-2^-30)*2^-1030*x,(1+2^-30))"), [1.0715086071862673e301, 4.831690603168681e-13]);
    lifted(atMantissa("POWER(1+2^-29+1.5*(1+2^-30)*2^-1029*x,0.5)"), [1.0715086081841875e301, 4.831690603168681e-13]);
  });

  it("carries a start of 1 to a huge power without splitting its exponent", () => {
    const start = reducedPowerStart(1, 2 ** 1000);
    assert.deepEqual([start.value.mantissa, start.value.exponent], [1, 0]);
    assert.ok(Number.isFinite(start.uncertainty.mantissa));
    const [, exactDerivative] = viewPowerSeries([2, 3], -1060);
    const [, roundedDerivative] = viewPowerSeries([2, 1 / 3], 3);
    assert.equal(exactDerivative?.uncertainty.mantissa, 0);
    assert.ok((roundedDerivative?.uncertainty.mantissa ?? 0) > 0);
  });
});
