// BLACKSCHOLES, IMPLIEDVOL and BINOMIAL.OPTION against QuantLib 1.44 over the cases
// tests/tools/generate_option_pricing_reference.py drew (prices, Greeks and tree prices to 1e-10, implied
// volatility to QuantLib's solver where the price identifies it), their argument rules both ways, and
// properties over generated options, which print their seed; rerun them with OPTION_PRICING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose } from "./closeness.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { binomialOptionPrice, MAX_TREE_STEPS } from "../../src/engine/functions/binomial-option-math.ts";
import { blackScholes, impliedVolatility, OPTION_OUTPUTS, type OptionTerms } from "../../src/engine/functions/black-scholes-math.ts";
import type { CellValue } from "../../src/engine/types.ts";

const SEED = Number(process.env["OPTION_PRICING_SEED"] ?? 20261213);
const TRIALS = 40;
const TOLERANCE = 1e-10;
// QuantLib solves to 1e-12 in volatility and the engine to brentq's 2e-12; their answers agree to the sum.
const IMPLIED_TOLERANCE = 1e-11;
const DAYS_PER_YEAR = 365;
// A central difference over this relative bump is accurate to about its square.
const BUMP = 1e-5;
const DIFFERENCE_TOLERANCE = 1e-6;

interface OptionCase extends Record<OptionOutput | "implied" | "binomial" | "steps" | "days", unknown> {
  kind: "analytic" | "binomial";
  type: "call" | "put";
  spot: number;
  strike: number;
  rate: number;
  dividend: number;
  vol: number;
  exercise?: "american" | "european";
  terminalDropped?: boolean;
}
type OptionOutput = (typeof OPTION_OUTPUTS)[number];

const isOptionCase = (value: unknown): value is OptionCase => isObject(value) && ["analytic", "binomial"].includes(String(Reflect.get(value, "kind")));
const cases = referenceCases("option-pricing-reference.json", isOptionCase);
const termsOf = (each: OptionCase): OptionTerms => ({ ...each, years: Number(each.days) / DAYS_PER_YEAR });
const termText = ({ type, spot, strike, years, rate, vol, dividend }: OptionTerms): string => `"${type}",${spot},${strike},${years},${rate},${vol},${dividend}`;

describe("against QuantLib 1.44", () => {
  it("prices every analytic case, with each Greek, to 1e-10", () => {
    cases
      .filter((each) => each.kind === "analytic")
      .forEach((each, index) => {
        OPTION_OUTPUTS.forEach((output) => {
          const expected = Number(output === "price" ? each.price : each[output]);
          assertRelativelyClose(formulaValue(`=BLACKSCHOLES(${termText(termsOf(each))},"${output}")`), expected, `case ${index} ${output}`, TOLERANCE);
        });
      });
  });

  it("finds QuantLib's implied volatility where the price identifies it, and otherwise one that reprices it", () => {
    cases
      .filter((each) => each.kind === "analytic")
      .forEach((each, index) => {
        const terms = termsOf(each);
        const implied = impliedVolatility(terms, Number(each.price));
        if (typeof each.implied === "number") assertRelativelyClose(implied, each.implied, `case ${index} implied`, IMPLIED_TOLERANCE);
        else if (typeof implied === "number")
          assertRelativelyClose(blackScholes({ ...terms, vol: implied }, "price"), Number(each.price), `case ${index} reprices`, TOLERANCE);
      });
  });

  it("prices every tree to 1e-10 where QuantLib keeps the payoff at expiry, and above QuantLib where it drops it", () => {
    cases
      .filter((each) => each.kind === "binomial")
      .forEach((each, index) => {
        const terms = termsOf(each);
        const answer = formulaValue(`=BINOMIAL.OPTION(${termText(terms)},${String(each.steps)},"${each.exercise ?? ""}")`);
        if (!each.terminalDropped) return assertRelativelyClose(answer, Number(each.binomial), `case ${index} tree`, TOLERANCE);
        const european = binomialOptionPrice(terms, Number(each.steps), "european");
        const floor = Math.max(Number(each.binomial), Number(european)) * (1 - TOLERANCE);
        assert.ok(Number(answer) >= floor, `case ${index}: ${String(answer)} below QuantLib ${String(each.binomial)} or the European ${String(european)}`);
      });
  });
});

const TERMS: OptionTerms = { type: "call", spot: 100, strike: 105, years: 0.5, rate: 0.03, dividend: 0, vol: 0.2 };
const answerOf = (formula: string): string => String(formulaValue(formula));

describe("argument rules", () => {
  it("reads the type and output in any case, q left out as 0, and refuses another word", () => {
    assert.equal(formulaValue('=BLACKSCHOLES("CALL",100,105,0.5,0.03,0.2)'), formulaValue('=BLACKSCHOLES("call",100,105,0.5,0.03,0.2,0,"price")'));
    assert.equal(formulaValue('=BLACKSCHOLES("call",100,105,0.5,0.03,0.2,0,"Delta")'), blackScholes(TERMS, "delta"));
    assert.equal(answerOf('=BLACKSCHOLES("straddle",100,105,0.5,0.03,0.2)'), "#VALUE!");
    assert.equal(answerOf('=BLACKSCHOLES("call",100,105,0.5,0.03,0.2,0,"vanna")'), "#VALUE!");
    assert.equal(answerOf('=BINOMIAL.OPTION("put",100,105,0.5,0.03,0.2,0,50,"bermudan")'), "#VALUE!");
    assert.equal(answerOf('=BLACKSCHOLES("call","x",105,0.5,0.03,0.2)'), "#VALUE!");
  });

  it("refuses S, K, T or σ at or below 0 with #NUM!", () => {
    ["0,105,0.5,0.03,0.2", "100,-1,0.5,0.03,0.2", "100,105,0,0.03,0.2", "100,105,0.5,0.03,0"].forEach((terms) => {
      assert.equal(answerOf(`=BLACKSCHOLES("call",${terms})`), "#NUM!", terms);
      assert.equal(answerOf(`=BINOMIAL.OPTION("put",${terms})`), "#NUM!", terms);
    });
    assert.equal(answerOf('=IMPLIEDVOL("call",5,100,105,0,0.03)'), "#NUM!");
  });

  it("refuses an implied volatility for a price at or outside the no-arbitrage bounds", () => {
    const lowerCall = 100 - 90 * Math.exp(-0.03 * 0.5);
    assert.equal(answerOf(`=IMPLIEDVOL("call",${lowerCall},100,90,0.5,0.03)`), "#NUM!");
    assert.equal(answerOf('=IMPLIEDVOL("call",100,100,90,0.5,0.03)'), "#NUM!");
    assert.equal(answerOf('=IMPLIEDVOL("put",105,100,105,0.5,0.03)'), "#NUM!");
    const { type, spot, strike, years, rate, dividend } = { ...TERMS, type: "put" as const };
    assert.equal(String(impliedVolatility({ type, spot, strike, years, rate, dividend }, strike * Math.exp(-rate * years))), "#NUM!");
    assert.equal(answerOf('=IMPLIEDVOL("put",0,100,105,0.5,0.03)'), "#NUM!");
    assertRelativelyClose(formulaValue(`=IMPLIEDVOL("call",${blackScholes(TERMS, "price")},100,105,0.5,0.03)`), 0.2, "inverts", TOLERANCE);
  });

  it("takes a whole number of steps from 2 to the cap, and refuses a tree too coarse for its drift", () => {
    [1, 2.5, MAX_TREE_STEPS + 1].forEach((steps) => assert.equal(answerOf(`=BINOMIAL.OPTION("put",100,105,0.5,0.03,0.2,0,${steps})`), "#NUM!", String(steps)));
    assert.equal(typeof formulaValue(`=BINOMIAL.OPTION("put",100,105,0.5,0.03,0.2,0,${MAX_TREE_STEPS})`), "number");
    assert.equal(answerOf('=BINOMIAL.OPTION("call",100,105,1,0.9,0.01,0,2)'), "#NUM!");
  });

  it("counts the tree's work on the meter: a node per step and level", () => {
    const counted = { steps: 0 };
    binomialOptionPrice(TERMS, 200, "american", (steps) => (counted.steps += steps));
    assert.equal(counted.steps, (200 * 201) / 2 + 200);
  });

  it("spills a value per strike over a range, as the other financial functions do", () => {
    const spilled = spilledBeside('=BLACKSCHOLES("call",100,A1:A3,0.5,0.03,0.2)', [[90], [100], [110]]);
    assert.deepEqual(
      spilled.map((row) => row[0]),
      [90, 100, 110].map((strike) => blackScholes({ ...TERMS, strike }, "price")),
    );
  });
});

const drawTerms = (random: Random): OptionTerms => ({
  type: pick(random, ["call", "put"] as const),
  spot: 50 + random() * 100,
  strike: 50 + random() * 100,
  years: 0.1 + random() * 2,
  rate: random() * 0.08 - 0.01,
  dividend: random() * 0.05,
  vol: 0.1 + random() * 0.6,
});

const bumped = (terms: OptionTerms, key: "spot" | "vol" | "years" | "rate", output: "price" | "delta"): number => {
  const step = terms[key] * BUMP;
  const at = (shift: number): number => blackScholes({ ...terms, [key]: terms[key] + shift }, output);
  return (at(step) - at(-step)) / (2 * step);
};

const near = (actual: CellValue | number, expected: number, label: string): void => assertRelativelyClose(actual, expected, label, DIFFERENCE_TOLERANCE);

describe(`properties over generated options (OPTION_PRICING_SEED=${SEED})`, () => {
  it("holds put-call parity, and each Greek is the price's derivative", () => {
    forTrials(SEED, TRIALS, (random) => {
      const terms = drawTerms(random);
      const parity = terms.spot * Math.exp(-terms.dividend * terms.years) - terms.strike * Math.exp(-terms.rate * terms.years);
      near(blackScholes({ ...terms, type: "call" }, "price") - blackScholes({ ...terms, type: "put" }, "price"), parity, "parity");
      near(blackScholes(terms, "delta"), bumped(terms, "spot", "price"), "delta");
      near(blackScholes(terms, "gamma"), bumped(terms, "spot", "delta"), "gamma");
      near(blackScholes(terms, "vega"), bumped(terms, "vol", "price"), "vega");
      near(blackScholes(terms, "theta"), -bumped(terms, "years", "price"), "theta");
      near(blackScholes(terms, "rho"), bumped(terms, "rate", "price"), "rho");
    });
  });

  it("IMPLIEDVOL inverts BLACKSCHOLES, and an American option is worth at least the European one", () => {
    forTrials(SEED, TRIALS, (random) => {
      const terms = drawTerms(random);
      assertRelativelyClose(impliedVolatility(terms, blackScholes(terms, "price")), terms.vol, "implied", DIFFERENCE_TOLERANCE);
      const steps = 20 + Math.floor(random() * 200);
      const american = binomialOptionPrice(terms, steps, "american");
      assert.ok(Number(american) >= Number(binomialOptionPrice(terms, steps, "european")), "American ≥ European");
      const intrinsic = Math.max(terms.type === "call" ? terms.spot - terms.strike : terms.strike - terms.spot, 0);
      assert.ok(Number(american) >= intrinsic, "American ≥ exercise now");
    });
  });

  it("the European tree converges on BLACKSCHOLES, and without dividends an American call is the European one", () => {
    forTrials(SEED, TRIALS, (random) => {
      const drawn = drawTerms(random);
      const terms = { ...drawn, type: "call" as const, dividend: 0, rate: Math.abs(drawn.rate) };
      assertRelativelyClose(binomialOptionPrice(terms, 400, "american"), Number(binomialOptionPrice(terms, 400, "european")), "no early exercise", TOLERANCE);
      const tree = Number(binomialOptionPrice(terms, 2000, "european"));
      assert.ok(Math.abs(tree - blackScholes(terms, "price")) < 0.01 * Math.max(1, terms.spot / 100), `tree ${tree}`);
    });
  });
});
