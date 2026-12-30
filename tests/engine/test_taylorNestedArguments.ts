/**
 * TAYLOR of EXP, SIN, COS, SINH and COSH whose argument lost a coefficient below the normal doubles (#737, nested
 * arguments): the call is read on its argument's bounds, so it answers #NUM! where it, or a later factor, lifts that loss,
 * and keeps main's answer where the loss stays below the doubles or the coefficient is a structural zero.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledColumnBeside } from "./formulaAnswers.ts";

const NUM = ["#NUM!"];
const answerOf = (body: string, order: number): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]);
const LOST = "2^-550*2^-550";
// Lost like LOST, but small enough that 2^60 leaves it below half a subnormal step.
const UNLIFTED = "1E-200*1E-200";

describe("TAYLOR of a call whose argument lost a coefficient (#737)", () => {
  it("refuses a call that lifts the lost coefficient itself", () => {
    assert.deepEqual(answerOf(`EXP(700+${LOST}*x)`, 1), NUM);
    assert.deepEqual(answerOf(`EXP(700+(${LOST}*x+x^2+2*x^4)/(0.5+x^2))`, 2), NUM);
    assert.deepEqual(answerOf(`EXP(700+IF(1,${LOST}*x,0))`, 1), NUM);
    assert.deepEqual(answerOf(`EXP(700+SIN(${LOST}*x))`, 1), NUM);
  });

  it("refuses a normal coefficient the lost argument moved", () => assert.deepEqual(answerOf("EXP(700+2^-537*(1.5*2^-538)*x)", 1), NUM));

  it("refuses a later factor's lift, from the same index or a later one", () => {
    assert.deepEqual(answerOf(`1E300*EXP(${LOST}*x)`, 1), NUM);
    assert.deepEqual(answerOf(`1E300*SINH(${LOST}*x)`, 1), NUM);
    // x^3 reads x's loss beside SIN's x^2 coefficient, which the loss does not reach (lossReach).
    assert.deepEqual(answerOf("1E300*COS(1E-200*1E-200*x+x^2)", 3), NUM);
    assert.deepEqual(answerOf("1E300*COSH(1E-200*1E-200*x+x^2)", 3), NUM);
  });

  it("keeps an unlifted loss, a structural zero and a cancellation's zero (#796)", () => {
    assert.deepEqual(answerOf(`EXP(${LOST}*x)`, 1), [1, 0]);
    assert.deepEqual(answerOf(`1E300*COS(${LOST}*x)`, 1), [1e300, 0]);
    assert.deepEqual(answerOf(`EXP(${LOST}*x+x^2-0.5*x^4)`, 4), [1, 0, 1, 0, 0]);
  });

  it("refuses a cancellation of equal calls whose affected coefficients carry independent bounds (#796)", () => {
    assert.deepEqual(answerOf(`2^100*(EXP(${LOST}*x)-EXP(${LOST}*x))`, 1), NUM);
    assert.deepEqual(answerOf("COSH(1E-300+1E-200*1E-200*x+2*x^2)-COSH(1E-300+1E-200*1E-200*x+2*x^2)", 3), NUM);
  });

  it("refuses a later cancellation that would lift a kept coefficient's width", () =>
    assert.deepEqual(answerOf(`2^100*(EXP(x+${LOST}*x^2)-(1+x+0.5*x^2))`, 2), NUM));

  it("keeps a cancellation of a coefficient the loss reaches only beside an exact 0", () => {
    assert.deepEqual(answerOf("SIN(2^-1023*x+x^2)*6-6*x^2", 2), [0, 2 ** -1023 * 6, 0]);
    assert.deepEqual(answerOf("1E200*(SINH(2^-520*2^-530*x+0.5*x^2)-SINH(0.5*x^2))", 4), [0, 1e200 * 2 ** -1050, 0, 0, 0]);
    assert.deepEqual(answerOf(`2^40*(SINH(20+x^2+${LOST}*x^3)-SINH(20+x^2+${LOST}*x^3))`, 4), [0, 0, 0, 0, 0]);
  });

  it("answers a coefficient the loss does not reach as the call without the loss answers it, its rounding included", () => {
    const pairs: [string, string][] = [
      [`2^60*(SIN(${UNLIFTED}*x^2+0.1*x^3)-0.1*x^3)`, "2^60*(SIN(0.1*x^3)-0.1*x^3)"],
      [`2^60*(EXP(${UNLIFTED}*x^2+0.1*x^3)-1-0.1*x^3)`, "2^60*(EXP(0.1*x^3)-1-0.1*x^3)"],
      [`2^60*(COS(x+0.1*x^2+${UNLIFTED}*x^3)-1+0.5*x^2+0.1*x^3)`, "2^60*(COS(x+0.1*x^2)-1+0.5*x^2+0.1*x^3)"],
    ];
    pairs.forEach(([withLoss, without]) => assert.deepEqual(answerOf(withLoss, 3), answerOf(without, 3), withLoss));
  });

  // A loss below a normal coefficient's rounding allowance is #618's rational guard's to judge, for a call as for its polynomial.
  it("answers a product with a reached coefficient as the same series written as a polynomial answers", () => {
    const pairs: [string, string, number][] = [
      [`(1+2^1000*x)*SIN(${UNLIFTED}*x+x^2)-x^2`, `(1+2^1000*x)*(${UNLIFTED}*x+x^2)-x^2`, 2],
      [`(1+2^1000*x)*EXP(${UNLIFTED}*x^2+x^3)-x^3`, `(1+2^1000*x)*(1+${UNLIFTED}*x^2+x^3)-x^3`, 3],
      [`(1+2^1000*x)*COS(x^2+${UNLIFTED}*x^4+x^5)+x^7`, `(1+2^1000*x)*(1-x^4/2-${UNLIFTED}*x^6-x^7)+x^7`, 7],
    ];
    pairs.forEach(([call, polynomial, order]) => assert.deepEqual(answerOf(call, order), answerOf(polynomial, order), call));
  });

  it("checks a cosine by its own coefficients the loss reaches, not the sine's", () => {
    assert.deepEqual(answerOf(`2^60*(COS(x+${LOST}*x^2)-1+0.5*x^2)`, 2), [0, 0, 0]);
    assert.deepEqual(answerOf(`2^60*(COSH(x+${LOST}*x^2)-1-0.5*x^2)`, 2), [0, 0, 0]);
    assert.deepEqual(answerOf(`2^60*(COS(x+${LOST}*x^2)-1+0.5*x^2)`, 3), NUM);
  });

  it("keeps the refusal an earlier generation makes", () => assert.deepEqual(answerOf("2^40*(TANH(2^-370*x)+EXP(2^-555*2^-555/3.2*x^3))", 3), NUM));

  it("leaves a lost start, LOG and EXP's own subnormal start as they were", () => {
    assert.deepEqual(answerOf(`1E300*SIN(${LOST}+x)`, 1), [0, 1e300]);
    assert.deepEqual(answerOf(`1E300*LOG(2,2+${LOST}*x)`, 1), [1e300, 0]);
    assert.deepEqual(answerOf("1*EXP(-745+1E300*x)", 1), [5e-324, 4.940656458412466e-24]);
  });
});

describe("TAYLOR of a call whose argument lost a coefficient, against #852's partner underflow (#737)", () => {
  it("still refuses a coefficient the loss does not reach where the check against its bound fails (#852's partner underflow)", () => {
    assert.deepEqual(answerOf(`2^40*SIN(1E-170*x^2+1E100*x^3+${UNLIFTED}*x^5)`, 7), NUM);
    assert.deepEqual(answerOf(`2^40*SINH(1E-170*x^2+1E100*x^3+${UNLIFTED}*x^5)`, 7), NUM);
  });

  it("still refuses where a cancellation exposes a partner the recurrence lost past a check that passed (#852)", () => {
    const argument = `2^-550*x^2+7*2^330*x^3+${UNLIFTED}*x^5+2^-726*x^7`;
    assert.deepEqual(answerOf(`2^40*(SIN(${argument})-2^-726*x^7)`, 7), NUM);
    assert.deepEqual(answerOf(`2^40*(SINH(${argument})-2^-726*x^7)`, 7), NUM);
  });

  it("still refuses where a cancellation exposes a product of normal factors the doubles rounded below the normal numbers", () => {
    assert.deepEqual(answerOf(`2^200*(EXP((1+9*2^-44)*2^-517*x^2+${UNLIFTED}*x^3+2^-1022*x^4)-2^-1022*x^4)`, 4), NUM);
    assert.deepEqual(answerOf(`2^200*(SIN(21*2^-362*x^2+${UNLIFTED}*x^5+2^-1022*x^6)-2^-1022*x^6)`, 6), NUM);
    assert.deepEqual(answerOf(`2^200*(SINH(21*2^-362*x^2+${UNLIFTED}*x^5+2^-1022*x^6)-2^-1022*x^6)`, 6), NUM);
  });

  it("still checks an outer call from where the reading before routes it, though an inner call's exact coefficient narrows it", () => {
    const inner = `(COS(${UNLIFTED}*x^5+x^3)-1)`;
    [7, 8].forEach((order) => assert.deepEqual(answerOf(`2^40*(SIN(2^-550*x^2+7*2^330*x^3+2^-726*x^7+${inner})-2^-726*x^7)`, order), NUM));
    assert.deepEqual(answerOf(`2^40*(SINH(2^-550*x^2+7*2^330*x^3+2^-726*x^7+${inner})-2^-726*x^7)`, 7), NUM);
    assert.deepEqual(answerOf(`2^200*(SIN(21*2^-362*x^2+(${inner}+0.5*x^6)+2^-1022*x^6)-2^-1022*x^6)`, 6), NUM);
    assert.deepEqual(answerOf(`2^200*(EXP((1+9*2^-44)*2^-517*x^2+(COS(${UNLIFTED}*x^3+x^2)-1+0.5*x^4)+2^-1022*x^4)-2^-1022*x^4)`, 4), NUM);
  });

  it("still refuses where an outer call's own check catches its partner underflow only on main's carried bound (#852)", () => {
    assert.deepEqual(answerOf(`SIN(1E-170*x^2+1E100*x^3+(COS(${UNLIFTED}*x^5+x^3)-1))`, 7), NUM);
    assert.deepEqual(answerOf(`SIN(1E-170*x^2+1E100*x^3+(COS(${UNLIFTED}*x^7+x^3+1E-242*x^4)-1))`, 7), NUM);
  });
});
