/**
 * TAYLOR of f(x)^g(x) where the plain route, EXP(g·LN f), passes the largest double though the coefficient does not,
 * which gave #NUM!. Values from tests/tools/generate_taylor_variable_power_reference.py (mpmath, 800 digits).
 *
 * The recovery is a permitted list and refuses recoverable cases on purpose: only a power as TAYLOR's whole answer, of a
 * base and an exponent each written as an exact polynomial (test_taylorExactPolynomial.ts), expanded at 0, with the
 * exponent starting at 0, 1 or 2. Rerun with TAYLOR_POWER_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { recoveredVariablePower } from "../../src/engine/functions/taylor-variable-power-math.ts";
import { power } from "../../src/engine/functions/taylor-rules.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["TAYLOR_POWER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 1_000;
const LONGEST = 6;
// Each route rounds every step, so a coefficient is a few roundings from mpmath's.
const RELATIVE_TOLERANCE = 2 ** -44;
// Two routes that each cancel terms in doubles agree to the size of the series, not of each coefficient.
const ROUTE_TOLERANCE = 2 ** -36;
const MOST_ANSWERED = 0.95;
const START_POWERS = [0, 1, 2];
const BOTH_VARYING = { base: false, exponent: false };
// Larger later coefficients make the plain route cancel past the tolerance, so it is no longer a check.
const LATER_DECADES = [-3, -1, 0];

const REFERENCE: [string, number[]][] = [
  ["=TAYLOR(LAMBDA(x,(0.25+x)^(1+1.5E308*x)),0,1)", [0.25, -5.19860385419959e307]],
  ["=TAYLOR(LAMBDA(x,POWER(0.25+x,1+1.5E308*x)),0,1)", [0.25, -5.19860385419959e307]],
  ["=TAYLOR(LAMBDA(x,(0.1+1E308*x)^(1+x)),0,1)", [0.1, 1e308]],
  ["=TAYLOR(LAMBDA(x,(1+1E308*x)^(1+x)),0,2)", [1, 1e308, 1e308]],
  ["=TAYLOR(LAMBDA(x,(0.25+x)^(1+1.5E308*x^2)),0,2)", [0.25, 1, -5.19860385419959e307]],
  ["=TAYLOR(LAMBDA(x,(0.25+x)^(2+1.5E308*x)),0,1)", [0.0625, -1.2996509635498976e307]],
  ["=TAYLOR(LAMBDA(x,(0.5+1E155*x)^(1+1E-5*x)),0,3)", [0.5, 1e155, 3.068528194400547e149, 1.0000000000000001e305]],
];

// From generate_taylor_variable_power_reference.py's DIRECT_CASES.
const CANCELLING_BASE = [0.5422217180021107, 14.814670854248106, 0.10475591449066997, -11.69324538204819, -1.3037130131851882, 14.369552826974541];
const CANCELLING_EXPONENT = [1, 0.0006270366723183543, -0.0009696622611954809, -0.0005043962204363198, 0.13602897932287306, -1.4465410839766264];
const CANCELLING_REFERENCE = [0.5422217180021107, 14.814462751295116, 0.10868128790931174, -11.571725190142674, -2.7048024498201193, 32.88218153979998];

// #NUM! on purpose. The first's x² coefficient lies past the largest double (mpmath: inf). In the next two the
// factored route's doubles stay finite but are wrong, the slope cancelled (mpmath −9.32524315160453E−17) or
// underflowed, and its bound does not vouch for them. The rest are outside the permitted list, whatever a recovery
// would give: an exponent starting at 1/2; a power another rule reads; an exponent whose slope a rounded quotient
// formed; a base a rounded quotient formed; a point other than 0; a base starting at 0; a parameter spelled POWER,
// which shadows the function.
const REFUSED = [
  "=TAYLOR(LAMBDA(x,(0.25+x)^(1+1.5E308*x)),0,2)",
  "=TAYLOR(LAMBDA(x,(0.1+x+1E307*x^2)^(2+8.68588963806504*x)),0,2)",
  "=TAYLOR(LAMBDA(x,(1E-170-1E138*x)^(2+4E305*x)),0,1)",
  "=TAYLOR(LAMBDA(x,(0.25+x)^(0.5+1.5E308*x)),0,1)",
  "=TAYLOR(LAMBDA(x,0.5*(0.25+x)^(1+1.5E308*x)),0,1)",
  "=TAYLOR(LAMBDA(x,(0.25+x)^(1+(1.6E308/1.1)*x)),0,1)",
  "=TAYLOR(LAMBDA(x,(0.25+x/1.1)^(1+1.5E308*x)),0,1)",
  "=TAYLOR(LAMBDA(x,(0.05*x)^(8E307*x-8E307*x^2+1)),1,1)",
  "=TAYLOR(LAMBDA(x,(x)^(1+1.5E308*x)),0,1)",
  "=TAYLOR(LAMBDA(power,POWER(0.25+power,1+1.5E308*power)),0,1)",
];

const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");
const isClose = (value: number, reference: number): boolean => Math.abs(value - reference) <= RELATIVE_TOLERANCE * Math.abs(reference);

describe("TAYLOR of a variable power whose plain route passes the largest double", () => {
  REFERENCE.forEach(([formula, expected]) => {
    it(formula, () => {
      const answer = spilledColumnBeside(formula, [[0]]);
      assert.ok(isNumbers(answer) && answer.length === expected.length, `${formula}: ${JSON.stringify(answer)}`);
      answer.forEach((value, k) => assert.ok(isClose(value, expected[k] ?? Number.NaN), `${formula} at k = ${k}: ${value}, mpmath ${expected[k]}`));
    });
  });

  REFUSED.forEach((formula) => {
    it(`refuses ${formula}`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]));
  });

  it("works a series the plain route cancels on (mpmath)", () => {
    const answer = recoveredVariablePower(CANCELLING_BASE, CANCELLING_EXPONENT);
    assert.ok(answer !== null, "declined");
    CANCELLING_REFERENCE.forEach((expected, k) => assert.ok(isClose(answer[k] ?? Number.NaN, expected), `k = ${k}: ${answer[k]}`));
  });

  it("works an exponent starting at 0 on the same route", () => {
    const answer = recoveredVariablePower([0.5, 1], [0, 1.5e308]);
    assert.ok(answer !== null && answer[0] === 1 && isClose(answer[1] ?? Number.NaN, -1.039720770839918e308), JSON.stringify(answer));
  });

  it("declines a base not above 0, a constant exponent, an exponent starting elsewhere and a coefficient no number", () => {
    [
      [
        [0, 1],
        [1, 1],
      ],
      [
        [-1, 1],
        [1, 1],
      ],
      [
        [2, 1],
        [1, 0],
      ],
      [
        [2, 1],
        [3, 1],
      ],
      [
        [2, 1],
        [0.5, 1],
      ],
      [
        [2, Number.POSITIVE_INFINITY],
        [1, 1],
      ],
      [
        [2, 1],
        [1, Number.NaN],
      ],
    ].forEach(([base = [], exponent = []]) => assert.equal(recoveredVariablePower(base, exponent), null, JSON.stringify([base, exponent])));
  });
});

const coefficient = (random: Random): number => (random() < 1 / 2 ? -1 : 1) * (1 / 2 + random()) * 10 ** pick(random, LATER_DECADES);
const seriesOf = (random: Random, start: number, length: number): number[] => Array.from({ length }, (_, k) => (k === 0 ? start : coefficient(random)));

describe("TAYLOR's factored variable power on ordinary series", () => {
  it(`agrees with the plain EXP(g·LN f) route where it answers, and answers most (seed ${SEED})`, () => {
    const answered = forTrialsCount(SEED, TRIALS, (random) => {
      const length = 2 + Math.floor(random() * (LONGEST - 1));
      const [base, exponent] = [seriesOf(random, 1 / 2 + random() * 2, length), seriesOf(random, pick(random, START_POWERS), length)];
      const [plain, factored] = [power(base, exponent, BOTH_VARYING), recoveredVariablePower(base, exponent)];
      const label = `seed ${SEED}: ${JSON.stringify([base, exponent])}`;
      assert.ok(Array.isArray(plain), label);
      if (factored === null) return false;
      const size = Math.max(1, ...plain.map(Math.abs));
      plain.forEach((value, k) => assert.ok(Math.abs(value - (factored[k] ?? Number.NaN)) <= ROUTE_TOLERANCE * size, `${label} at k = ${k}`));
      return true;
    });
    // The route declines where cancellation leaves its bound above the limit; that must stay the exception.
    assert.ok(answered >= MOST_ANSWERED * TRIALS, `seed ${SEED}: answered ${answered} of ${TRIALS}`);
  });
});

/** The trials for which `trial` returned true. */
function forTrialsCount(seed: number, trials: number, trial: (random: Random) => boolean): number {
  const counted = { answered: 0 };
  forTrials(seed, trials, (random) => {
    counted.answered += trial(random) ? 1 : 0;
  });
  return counted.answered;
}
