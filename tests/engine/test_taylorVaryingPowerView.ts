/**
 * TAYLOR of a power whose exponent varies, with a coefficient below the normal doubles read by a later large factor
 * (#737): a consumer that lifts it keeps its plain answer only within f^m·EXP((g − m)·LN f)'s scaled bound, and answers
 * #NUM! otherwise. The root's own recovery is unchanged.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { functionView, VARYING_POWER, viewRuleName } from "../../src/engine/functions/taylor-function-bounds.ts";
import { boundedVariablePower } from "../../src/engine/functions/taylor-variable-power-math.ts";
import { viewPowerSeries } from "../../src/engine/functions/taylor-power-start-math.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";

const NUM = ["#NUM!"];

const answerOf = (body: string, order: number): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]);

describe("TAYLOR of a power whose exponent varies, bounded as f^m·EXP((g − m)·LN f) (#737)", () => {
  it("refuses a lifted lost coefficient: whole, non-whole and large m, a base just above 0, either syntax", () =>
    [
      ["1E300*(1+1E-200*x)^(2+x)", 3],
      ["1E300*POWER(1+1E-200*x,0.5+x^2)", 2],
      ["1E300*(0.99951171875+x)^(1536000+x)", 1],
      ["1E300*(2^-1074+2^-1074*x)^(1.5+x)", 1],
      ["1E300*(1E-200+x)^(2+x)", 1],
    ].forEach(([body, order]) => assert.deepEqual(answerOf(String(body), Number(order)), NUM, String(body))));

  it("keeps what the bound holds, exact starts and derivatives, and cancellations of equal calls", () => {
    assert.deepEqual(answerOf("1E300*(1+1E-200*x)^(2+x)", 2), [1e300, 2e100, 1e100]);
    assert.deepEqual(answerOf("1E300*(1+2^-1010*x)^(0.0001220703125+x)", 1), [1e300, 1.1125369292536007e-8]);
    assert.deepEqual(answerOf("1E300*((2+1E100*x)^(-1060+x)-2^-1060)", 1), [0, -4.290228916975381e83]);
    assert.deepEqual(answerOf("1E300*((2+1E100*x)^(-1060+x)-(2+1E100*x)^(-1060+x))", 1), [0, 0]);
    assert.deepEqual(answerOf("1E300*((2+x)^(0.5+x)-(2+x)^(0.5+x))", 2), [0, 0, 0]);
    assert.deepEqual(answerOf("1E300*((1+2^-1074*x)^(0.25+x)-(1+2^-1074*x)^(0.25+x))", 1), [0, 0]);
    assert.deepEqual(answerOf("1*(2+2^-1074*x)^(2^-535*x)", 2), [1, 6.162795841082125e-162, 2e-323]);
  });

  // As for a constant exponent, a start past the route's carried exponents vouches for nothing, so its 0 is refused.
  it("fails closed where the route bounds nothing", () => assert.deepEqual(answerOf("1*(2+x)^(-1E10+x)", 1), NUM));

  it("leaves the root's own recovery as it was", () => assert.deepEqual(answerOf("(1E-200+x)^(2+x)", 1), [0, 2e-200]));

  // f^(1+x³) = f·EXP(x³·LN f) for f = 1 + a·x has x³ exactly 0; the plain route's subnormal residue is no lost 0.
  it("refuses a nonzero plain coefficient the bound proves exactly 0, and leaves the root's 0", () => {
    assert.deepEqual(answerOf("1E300*(1+27E-102*x)^(1+x^3)", 3), NUM);
    assert.deepEqual(answerOf("1*POWER(1+27E-102*x,1+x^3)", 3), NUM);
    assert.deepEqual(answerOf("(1+27E-102*x)^(1+x^3)", 3), [1, 2.7e-101, 0, 0]);
  });

  // A later route's bound can vouch for a lift an earlier one refused, so the varying power is a generation of its own.
  it("keeps a refusal the earlier readings make", () => assert.deepEqual(answerOf("1E300*((1+2^-1074*x)^0.25+(1+2^-1074*x)^(0.75+x))", 1), NUM));
});

describe("viewRuleName", () => {
  const routes = ["POWER", VARYING_POWER];
  it("reads a power whose exponent varies by the varying route only where the routes have it", () => {
    assert.equal(
      viewRuleName(
        "POWER",
        [
          [2, 1],
          [0.5, 1],
        ],
        routes,
      ),
      VARYING_POWER,
    );
    assert.equal(
      viewRuleName(
        "POWER",
        [
          [2, 1],
          [0.5, 1],
        ],
        ["POWER"],
      ),
      "POWER",
    );
    assert.equal(
      viewRuleName(
        "POWER",
        [
          [2, 1],
          [0.5, 0],
        ],
        routes,
      ),
      "POWER",
    );
    assert.equal(viewRuleName("POWER", [[2, 1]], routes), "POWER");
    assert.equal(
      viewRuleName(
        "EXP",
        [
          [2, 1],
          [0.5, 1],
        ],
        routes,
      ),
      "EXP",
    );
  });
});

describe("boundedVariablePower", () => {
  it("is null for a base not above 0, an exponent that does not vary or a coefficient that is no finite number", () => {
    [
      [
        [0, 1],
        [0.5, 1],
      ],
      [
        [-2, 1],
        [2, 1],
      ],
      [
        [2, 1],
        [0.5, 0],
      ],
      [
        [2, Number.NaN],
        [0.5, 1],
      ],
      [
        [2, 1],
        [0.5, Number.POSITIVE_INFINITY],
      ],
    ].forEach(([base, exponent]) => assert.equal(boundedVariablePower(base ?? [], exponent ?? []), null, String([base, exponent])));
    assert.equal(
      functionView(
        VARYING_POWER,
        [
          [2, 0],
          [0.5, 1],
        ],
        [0, 0],
      ),
      null,
    );
  });

  it("carries f^m's own coefficients where EXP's has no term yet, so an exact one stays exact", () => {
    const base = [1, 2 ** -1074];
    assert.deepEqual(boundedVariablePower(base, [0.25, 1]), viewPowerSeries(base, 0.25));
  });
});
