/**
 * TAYLOR of f(x)^g(x) from a small but normal start, where the plain route, EXP(g·LN f), rounds e^(g₀·ln f₀) and sums
 * LN f's coefficients, growing like (f₁/f₀)^k, that cancel to the answer (#686). The factored route answers where it
 * shows a plain coefficient off; elsewhere the plain coefficients stand. Values from
 * tests/tools/generate_taylor_variable_power_cancel_reference.py (mpmath). Rerun the generated check with
 * TAYLOR_POWER_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { correctedVariablePower, recoveredVariablePower } from "../../src/engine/functions/taylor-variable-power-math.ts";
import { power } from "../../src/engine/functions/taylor-rules.ts";
import { spilledColumnBeside } from "./formulaAnswers.ts";
import { describeReference, pandasReference } from "./pandasReference.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

interface CancelCase {
  formula: string;
  coefficients: (number | null)[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isCancelCase = (value: unknown): value is CancelCase =>
  isRecord(value) &&
  typeof value["formula"] === "string" &&
  Array.isArray(value["coefficients"]) &&
  value["coefficients"].every((each) => each === null || typeof each === "number");

const SEED = Number(process.env["TAYLOR_POWER_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
// The factored route answers a coefficient only within 2^-40 of itself, before its final rounding.
const RELATIVE_TOLERANCE = 2 ** -40;
// The correction's cutoff, twice the factored route's bound.
const SHOWN_WRONG = 2 ** -39;
const MOST_KEPT = 0.9;
const BOTH_VARYING = { base: false, exponent: false };
const START_POWERS = [0, 1, 2];
const LONGEST = 6;

// The gap is divided by the tolerance, exactly, as a product with a small reference could round up on the subnormal grid.
const isClose = (value: unknown, reference: number): boolean =>
  typeof value === "number" && Math.abs(value - reference) / RELATIVE_TOLERANCE <= Math.abs(reference);

/** Every coefficient within the route's limit of mpmath's; a case with one outside the normal doubles is another route's. */
function assertCancelCase({ formula, coefficients }: CancelCase): void {
  if (coefficients.some((value) => value === null)) return;
  const answer = spilledColumnBeside(formula, [[0]]);
  assert.equal(answer.length, coefficients.length, `${formula}: ${JSON.stringify(answer)}`);
  coefficients.forEach((expected, k) =>
    assert.ok(isClose(answer[k], expected ?? Number.NaN), `${formula} at k = ${k}: ${String(answer[k])}, mpmath ${expected}`),
  );
}

describeReference(
  "TAYLOR of a variable power from a small normal start (#686)",
  pandasReference("taylor-variable-power-cancel-reference.json", isCancelCase),
  ({ formula }) => formula,
  assertCancelCase,
);

describe("TAYLOR's correction of a variable power, and where it stops", () => {
  // The plain x³ is 0 where the factored route's is about −228.76: a later step that reads it is refused (#737).
  it("keeps the plain coefficients where a later step reads the power, and refuses one its bound shows lost", () => {
    assert.deepEqual(
      spilledColumnBeside("=TAYLOR(LAMBDA(x,0.5*(1E-100+x)^(2+x)),0,2)", [[0]]),
      [4.99999999999989e-201, 9.99999999999978e-101, 0.49999999999998895],
    );
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,0.5*(1E-100+x)^(2+x)),0,3)", [[0]]), ["#NUM!"]);
  });

  it("keeps the plain coefficients bit for bit where the factored route agrees with them", () => {
    const plain = power([1e-100, 1, 0], [2, 1, 0], BOTH_VARYING);
    assert.deepEqual(spilledColumnBeside("=TAYLOR(LAMBDA(x,POWER(1E-100+x,2+x)),0,2)", [[0]]), plain);
  });

  it("keeps a plain series exactly at the cutoff, and replaces all of one a step past it", () => {
    const [base, exponent] = [
      [1, 1],
      [1, 1],
    ];
    assert.deepEqual(recoveredVariablePower(base, exponent), [1, 1]);
    assert.equal(correctedVariablePower(base, exponent, [1 + 2 ** -45, 1 + SHOWN_WRONG]), null);
    assert.deepEqual(correctedVariablePower(base, exponent, [1 + 2 ** -45, 1 + SHOWN_WRONG + Number.EPSILON]), [1, 1]);
  });

  it(`answers an ordinary series from the factored route only where that route shows the plain one off (seed ${SEED})`, () => {
    const kept = { count: 0 };
    forTrials(SEED, TRIALS, (random) => {
      const [base, exponent] = drawnPower(random, 2 + Math.floor(random() * (LONGEST - 1)));
      const [plain, factored] = [power(base, exponent, BOTH_VARYING), recoveredVariablePower(base, exponent)];
      assert.ok(Array.isArray(plain), `seed ${SEED}: ${JSON.stringify([base, exponent])}`);
      const agrees =
        factored === null || plain.every((value, k) => Math.abs(value - (factored[k] ?? Number.NaN)) / SHOWN_WRONG <= Math.abs(factored[k] ?? Number.NaN));
      assert.deepEqual(correctedVariablePower(base, exponent, plain), agrees ? null : factored, `seed ${SEED}: ${JSON.stringify([base, exponent])}`);
      kept.count += agrees ? 1 : 0;
    });
    // Where the plain route does not cancel, the correction must stay the exception.
    assert.ok(kept.count >= MOST_KEPT * TRIALS, `seed ${SEED}: kept ${kept.count} of ${TRIALS}`);
  });
});

const coefficient = (random: Random): number => (random() < 1 / 2 ? -1 : 1) * (1 / 2 + random()) * 10 ** pick(random, [-1, 0, 1]);

/** A base starting between 1/2 and 5/2 and an exponent starting at 0, 1 or 2, of `length` coefficients each. */
const drawnPower = (random: Random, length: number): [number[], number[]] => [
  Array.from({ length }, (_, k) => (k === 0 ? 1 / 2 + random() * 2 : coefficient(random))),
  Array.from({ length }, (_, k) => (k === 0 ? pick(random, START_POWERS) : coefficient(random))),
];
