// INTEG.TEXT's rule for whole powers from 3 of TAN, COT, SEC, CSC and TANH of a linear u, by the reduction formulas
// (tangent-power-math.ts). sympy's answers are in test_symbolicIntegral.ts's reference suite; here the text's shape,
// the bodies left at #N/A, and generated bodies: F' = f by DERIV.TEXT and F(b) − F(a) against INTEGRATE on a branch,
// and on any branch the text has a value wherever the body does. Rerun with INTEG_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import {
  baseSeed,
  CONFIRMING_PIECES,
  CONFIRMING_TOLERANCE,
  confirmedByPieces,
  derivativeMatches,
  expectGeneratedIntegral,
  integralMatches,
  integralOf,
  pieceFormulas,
  piecewiseSum,
  SMALL,
  valueAt,
} from "./symbolicIntegralChecks.ts";

describe("INTEG.TEXT's rule for powers of TAN, COT, SEC, CSC and TANH", () => {
  it("reduces the power two at a time down to x or the first power's logarithm, over the body's own u", () => {
    assert.equal(integralOf("TAN(x)^3"), "1/2*TAN(x)^2 + LN(ABS(COS(x)))");
    assert.equal(integralOf("TAN(x)^4"), "1/3*TAN(x)^3 - TAN(x) + x");
    assert.equal(integralOf("COT(2*x)^3"), "-(1/4*COT(2*x)^2) - 1/2*LN(ABS(SIN(2*x)))");
    assert.equal(integralOf("SEC(x)^3"), "1/2*(SEC(x)*TAN(x)) + 1/2*LN(ABS(TAN(x/2 + PI()/4)))");
    assert.equal(integralOf("SEC(x)^4"), "1/3*(SEC(x)^2*TAN(x)) + 2/3*TAN(x)");
    assert.equal(integralOf("CSC(x)^3"), "-(1/2*(CSC(x)*COT(x))) + 1/2*LN(ABS(TAN(x/2)))");
    assert.equal(integralOf("TANH(x/2)^4"), "-(2/3*TANH(x/2)^3) - 2*TANH(x/2) + x");
    assert.equal(integralOf("POWER(TAN(x), 5)"), "1/4*TAN(x)^4 - 1/2*TAN(x)^2 - LN(ABS(COS(x)))");
    // The square keeps its own rule's text.
    assert.equal(integralOf("TAN(x)^2"), "TAN(x) - x");
  });

  it("answers #N/A past the cap, for a power that is not whole from 3, a polynomial factor or a u that is not linear", () => {
    ["SEC(x)^13", "TAN(x)^-3", "TAN(x)^2.5", "TAN(x)^x", "x*TAN(x)^3", "TAN(x^2)^3", "TAN(0*x + 1)^3", "TAN(x)^3*SEC(x)"].forEach((body) =>
      assert.equal(integralOf(body), "#N/A", body),
    );
  });

  it("integrates the cap's own power, one below the first #N/A", () => {
    const text = integralOf("SEC(x)^12");
    assert.equal(typeof text, "string");
    assert.ok(derivativeMatches("SEC(x)^12", String(text), 0.7), String(text));
  });
});

// INTEGRATE over [2.82, −2.09] misses this body's integral past the check's agreement (scipy's quad does too), where its pieces do not.
const QUAD_MISSED_BODY = "(1.5)*TANH(1.5*x + 0.5)^6";
const QUAD_MISSED_ENDS: readonly [number, number] = [2.82, -2.09];
// A slip the size of quad's miss, which the check must still catch.
const QUAD_MISS_SIZED_SLIP = "1E-4*x";
// A slip inside the agreement but not inside it less the sixteen pieces' budget, each piece's floor of 1 included.
const BUDGET_SIZED_SLIP = "8.79E-8*x";
// A term undefined at the first eighth's midpoint: one count's pieces then fail, so the other count alone cannot confirm.
const EIGHTH_UNDEFINED_TERM = " + 0/SQRT((x - 2.513125)^2 - 1E-14)";
// Odd terms whose integral over [−r, r] is 0, while INTEGRATE's pieces of it cancel to their rounding.
const CANCELLING_BODY = "(2)*SINH((3*x + 3)/2)^4 + (-2)*SINH((3*x + -3)/2)^4";
// INTEGRATE summed over four pieces of [−3.89, 3.89] rounds to this slip's F(b) − F(a).
const FOUR_PIECE_END = 3.89;
const FOUR_PIECE_SLIP = "0.00001*x";
// Over [−3.72, 3.72] with an even term added, both piece counts' sums round alike to the text whose x-term is this.
const BOTH_COUNTS_END = 3.72;
const BOTH_COUNTS_BODY = `${CANCELLING_BODY} + (1)*COSH((1*x + 1)/2)^2`;
const [RIGHT_X_TERM, SLIPPED_X_TERM] = ["1/2*x", "0.49999875*x"];

// Three terms whose pieces' sizes add to several times their sum, which INTEGRATE over [−2.09, 2.82] misses.
const SIZED_PIECES_BODY = "(3)*TANH(1.5*x + 0.5)^6 + (2)*TAN(0.25*x + 0)^7 + (3)*TANH(0.5*x + -2)^7";
const SIZED_PIECES_ENDS: readonly [number, number] = [-2.09, 2.82];

// The check's agreement about a sum of 0, and an error budget that takes part of it.
const BOUNDARY_AGREEMENT = 1e-7;
const BOUNDARY_BUDGET = 2e-8;
// Outside the agreement scaled by the sums, inside it scaled by the candidate.
const SELF_SCALED_FOUND = 2.00000019900001;
const [FIRST_BUDGET, SECOND_BUDGET] = [8e-10, 1.6e-9];
const OWN_SUM = 9.88e-8;
// A sum whose agreement scales past the floor of 1, and residuals that put it, with the budget, either side of it.
const SCALED_SUM = 2.4;
const SCALED_BUDGET = 4e-8;
const [INSIDE_SCALED, OUTSIDE_SCALED] = [1.9e-7, 2.1e-7];
// Just past the agreement about a sum of 0, budget included.
const PAST_ZERO_AGREEMENT = 1e-15;
// An integral of x over [0, 1] slipped just inside the agreement, so pieces' budgets would refuse it, and just past it.
const [JUST_INSIDE, JUST_PAST] = ["0.500000099*x^2", "0.50000015*x^2"];
// The same either side of the agreement scaled by an integral of 2, where scaling by the candidate would pass both.
const [SCALED_JUST_INSIDE, SCALED_JUST_PAST] = ["2.000000199*x", "2.00000020000001*x"];

describe("the check of F(b) − F(a) against INTEGRATE", () => {
  it("passes the right text where INTEGRATE over the whole interval misses, and fails a text off by as much", () => {
    const text = String(integralOf(QUAD_MISSED_BODY));
    assert.ok(integralMatches(QUAD_MISSED_BODY, text, ...QUAD_MISSED_ENDS), text);
    assert.ok(!integralMatches(QUAD_MISSED_BODY, `${text} + ${QUAD_MISS_SIZED_SLIP}`, ...QUAD_MISSED_ENDS), text);
    assert.ok(!integralMatches(QUAD_MISSED_BODY, `${text} + ${BUDGET_SIZED_SLIP}`, ...QUAD_MISSED_ENDS), text);
    assert.ok(!integralMatches(QUAD_MISSED_BODY + EIGHTH_UNDEFINED_TERM, text, ...QUAD_MISSED_ENDS), text);
  });

  it("passes the right text where the pieces' sizes add to several times their sum", () => {
    const text = String(integralOf(SIZED_PIECES_BODY));
    assert.ok(integralMatches(SIZED_PIECES_BODY, text, ...SIZED_PIECES_ENDS), text);
  });

  it("fails a slipped text that pieces cancelling to their rounding agree with", () => {
    const fourPieceSlip = `${String(integralOf(CANCELLING_BODY))} + ${FOUR_PIECE_SLIP}`;
    assert.ok(!integralMatches(CANCELLING_BODY, fourPieceSlip, -FOUR_PIECE_END, FOUR_PIECE_END), fourPieceSlip);
    const right = String(integralOf(BOTH_COUNTS_BODY));
    assert.ok(right.includes(RIGHT_X_TERM), right);
    assert.ok(integralMatches(BOTH_COUNTS_BODY, right, -BOTH_COUNTS_END, BOTH_COUNTS_END), right);
    const slipped = right.replace(RIGHT_X_TERM, SLIPPED_X_TERM);
    assert.ok(!integralMatches(BOTH_COUNTS_BODY, slipped, -BOTH_COUNTS_END, BOTH_COUNTS_END), slipped);
  });
});

describe("the confirmation of a miss on pieces", () => {
  it("confirms a miss only where every count's sum agrees, from pieces that do not cancel", () => {
    const [agreeing, other] = [
      { sum: 2, errorBudget: 1e-9 },
      { sum: 3, errorBudget: 1e-9 },
    ];
    assert.ok(confirmedByPieces(2, [agreeing, agreeing]));
    assert.ok(!confirmedByPieces(2, [agreeing, other]));
    assert.ok(!confirmedByPieces(2, [other, agreeing]));
    assert.ok(!confirmedByPieces(2, []));
    assert.ok(!confirmedByPieces(2, [agreeing, { sum: 2, errorBudget: 1e-6 }]));
    assert.ok(!confirmedByPieces(Number.NaN, [agreeing]));
    assert.ok(!confirmedByPieces(SELF_SCALED_FOUND, [agreeing, agreeing]));
    const selfScaled = { ...agreeing, sum: SELF_SCALED_FOUND };
    assert.ok(!confirmedByPieces(SELF_SCALED_FOUND, [agreeing, selfScaled]));
    assert.ok(!confirmedByPieces(SELF_SCALED_FOUND, [selfScaled, agreeing]));
    // Each sum is held to its own budget: the second fails with its own, and would pass with the first's.
    assert.ok(
      !confirmedByPieces(0, [
        { sum: 0, errorBudget: FIRST_BUDGET },
        { sum: OWN_SUM, errorBudget: SECOND_BUDGET },
      ]),
    );
    assert.ok(!confirmedByPieces(-agreeing.sum, [agreeing, agreeing]));
    assert.ok(!confirmedByPieces(2, [{ sum: Number.NaN, errorBudget: Number.NaN }]));
    // Off by less than the agreement, but not by less than the agreement less the budget.
    const budgeted = { sum: 0, errorBudget: BOUNDARY_BUDGET };
    assert.ok(confirmedByPieces(BOUNDARY_AGREEMENT - BOUNDARY_BUDGET, [budgeted, budgeted]));
    assert.ok(!confirmedByPieces(BOUNDARY_AGREEMENT - BOUNDARY_BUDGET / 2, [budgeted, budgeted]));
    assert.ok(!confirmedByPieces(BOUNDARY_AGREEMENT - BOUNDARY_BUDGET + PAST_ZERO_AGREEMENT, [budgeted, budgeted]));
    [SCALED_SUM, -SCALED_SUM].forEach((sum) => {
      const scaled = { sum, errorBudget: SCALED_BUDGET };
      assert.ok(confirmedByPieces(sum + Math.sign(sum) * INSIDE_SCALED, [scaled, scaled]), String(sum));
      assert.ok(!confirmedByPieces(sum + Math.sign(sum) * OUTSIDE_SCALED, [scaled, scaled]), String(sum));
    });
  });

  it("takes INTEGRATE's whole answer within the agreement, and passes a body INTEGRATE answers no number for", () => {
    assert.ok(integralMatches("x", JUST_INSIDE, 0, 1));
    assert.ok(!integralMatches("x", JUST_PAST, 0, 1));
    assert.ok(integralMatches("2", SCALED_JUST_INSIDE, 0, 1));
    assert.ok(!integralMatches("2", SCALED_JUST_PAST, 0, 1));
    assert.ok(integralMatches("1/0", "x", 0, 1));
  });

  it("integrates each piece at the confirming tolerance, budgeting each piece by its own size", () => {
    assert.deepEqual(pieceFormulas("x", -1, 1, 2), ["=INTEGRATE(LAMBDA(x, x), -1, 0, 1e-10)", "=INTEGRATE(LAMBDA(x, x), 0, 1, 1e-10)"]);
    assert.deepEqual([CONFIRMING_PIECES, CONFIRMING_TOLERANCE], [[8, 16], 1e-10]);
    assert.deepEqual(piecewiseSum([0.5, -3.5, 2.5]), {
      sum: -0.5,
      errorBudget: CONFIRMING_TOLERANCE * 1 + CONFIRMING_TOLERANCE * 3.5 + CONFIRMING_TOLERANCE * 2.5,
    });
    assert.ok(Number.isNaN(piecewiseSum([1, "#NUM!"]).sum));
    assert.deepEqual(piecewiseSum([]), { sum: 0, errorBudget: 0 });
    assert.deepEqual(piecewiseSum([0]), { sum: 0, errorBudget: CONFIRMING_TOLERANCE });
  });
});

// TAN, COT, SEC or CSC whose u stays on one branch, between two poles, for every point in [−4, 4]; or TANH of any linear u.
const POWERED_CALLS: readonly ((random: Random) => string)[] = [
  (random) => `${pick(random, ["TAN", "SEC"])}(${pick(random, [0.25, -0.25])}*x + ${pick(random, [0, 0.25, -0.25])})`,
  (random) => `${pick(random, ["COT", "CSC"])}(${pick(random, [0.125, -0.125])}*x + ${pick(random, [1, 1.5, 2])})`,
  (random) => `TANH(${pick(random, SMALL)}*x + ${pick(random, SMALL)})`,
];
const POWERS = [3, 4, 5, 6, 7];
const powered = (random: Random): string => `${pick(random, POWERED_CALLS)(random)}^${pick(random, POWERS)}`;

// Any branch: the text must have a value wherever the body does, poles crossed.
const WIDE_RANGE = 50;
const linear = (random: Random): string => `(${pick(random, SMALL)}*x + ${pick(random, SMALL)})`;

describe(`generated powers of TAN, COT, SEC, CSC and TANH (seed ${baseSeed}; rerun with INTEG_SEED=${baseSeed})`, () => {
  it("on a branch: always integrated, with F' = f and F(b) − F(a) = INTEGRATE", () => {
    forTrials(baseSeed + 8, 60, (random) => expectGeneratedIntegral(random, [powered]));
  });

  it("on any branch: the text has a value wherever the body does, and F' = f there", () => {
    forTrials(baseSeed + 9, 60, (random) => {
      const body = `${pick(random, ["TAN", "COT", "SEC", "CSC", "TANH"])}(${linear(random)})^${pick(random, POWERS)}`;
      const text = integralOf(body);
      assert.ok(typeof text === "string" && !text.startsWith("#"), `seed ${baseSeed}: ${body}: ${String(text)}`);
      const at = Math.round((random() * 2 - 1) * WIDE_RANGE * 100) / 100;
      assert.ok(typeof valueAt(body, at) !== "number" || typeof valueAt(text, at) === "number", `seed ${baseSeed}: ${body}: ${text} at ${at}`);
      assert.ok(derivativeMatches(body, text, at), `seed ${baseSeed}: ${body}: F' of ${text} at ${at}`);
    });
  });
});
