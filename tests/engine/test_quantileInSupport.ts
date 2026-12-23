/**
 * DIST's ppf stays inside its family's support: a quantile computed to the last place can round past an end, and a
 * large scale turns that last place into a large miss. Rerun with QUANTILE_SUPPORT_SEED=<seed>.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calledParameters,
  areValidParameters,
  distributionValue,
  FIT_FAMILIES,
  standardFamily,
  type FitFamily,
} from "../../src/engine/functions/distribution-fit-families.ts";
import { intoSupport } from "../../src/engine/functions/support-clamp.ts";
import { expectAll } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["QUANTILE_SUPPORT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 30_000;
const EXPONENT_SPREAD = 40;
const SMALLEST_EXPONENT = 1000;
const MANTISSA_BITS = 52;
const LARGE_LOC = 1e15;
const LARGE_SCALE = 1e18;
const MOST_SHAPES = 2;

const magnitude = (random: Random): number => (random() < 0.5 ? -1 : 1) * 2 ** Math.floor(random() * EXPONENT_SPREAD - EXPONENT_SPREAD / 2) * (1 + random());

/** q near 0, near 1, or anywhere: the ends are where a rounded quantile can leave the support. */
function quantileLevel(random: Random): number {
  const kind = random();
  if (kind < 0.4) return (2 ** -Math.floor(random() * SMALLEST_EXPONENT) * (1 + random())) / 2;
  if (kind < 0.8) return 1 - 2 ** -Math.floor(1 + random() * MANTISSA_BITS);
  return random();
}

/** How many shapes the family takes: scipy's positional call takes no fewer. */
const shapeCountOf = (family: FitFamily): number =>
  [0, 1, MOST_SHAPES].find(
    (count) =>
      calledParameters(
        family,
        Array.from({ length: count }, () => 1),
      ) !== null,
  ) ?? 0;

/** Parameters a family takes, drawn at ordinary and very large loc and scale; null when the draw is not valid. */
function drawnParameters(random: Random, family: FitFamily): ReturnType<typeof calledParameters> {
  const shapes = Array.from({ length: shapeCountOf(family) }, () => (random() < 0.5 ? magnitude(random) : random() * 4 - 1)).toSorted((x, y) => x - y);
  const loc = random() < 0.3 ? magnitude(random) * LARGE_LOC : magnitude(random);
  const scale = Math.abs(magnitude(random)) * (random() < 0.3 ? LARGE_SCALE : 1);
  const parameters = calledParameters(family, [...shapes, loc, scale]);
  return parameters !== null && areValidParameters(family, parameters) ? parameters : null;
}

describe("intoSupport", () => {
  it("keeps a value inside and moves one outside to the nearer end", () => {
    assert.equal(intoSupport(0.5, 0, 1), 0.5);
    assert.equal(intoSupport(0, 0, 1), 0);
    assert.equal(intoSupport(1, 0, 1), 1);
    assert.equal(intoSupport(-1e-300, 0, 1), 0);
    assert.equal(intoSupport(1 + Number.EPSILON, 0, 1), 1);
    assert.equal(intoSupport(-Infinity, -Infinity, Infinity), -Infinity);
    assert.equal(intoSupport(5, 2, 2), 2);
  });

  it("leaves NaN as NaN", () => {
    assert.ok(Number.isNaN(intoSupport(Number.NaN, 0, 1)));
  });
});

describe(`DIST ppf (seed ${SEED})`, () => {
  it("answers inside the support for every family, at the ends of q and at very large loc and scale", () => {
    forTrials(SEED, TRIALS, (random) => {
      const family = FIT_FAMILIES[Math.floor(random() * FIT_FAMILIES.length)] ?? "norm";
      const parameters = drawnParameters(random, family);
      if (parameters === null) return;
      const q = quantileLevel(random);
      const x = distributionValue("ppf", family, parameters, q);
      if (Number.isNaN(x)) return;
      const [lower, upper] = standardFamily(family).support(parameters.shapes);
      const label = `${family} ${JSON.stringify(parameters)} q=${q}`;
      assert.ok(x >= parameters.loc + parameters.scale * lower, label);
      assert.ok(x <= parameters.loc + parameters.scale * upper, label);
    });
  });

  it("answers the support's lower end for truncnorm far into its lower tail at a large scale", () => {
    expectAll([[`=DIST("truncnorm",1E-20,{0.05859375,10,-5.859375E18,1E20},"ppf")`, 0]]);
  });

  // mpmath's root (truncnorm-narrow-reference.json), three units below the upper end, inside the support.
  it("answers within the support for truncnorm at the last q below 1", () => {
    expectAll([[`=DIST("truncnorm",1-2^(-53),{-0.00390625,0.001953125},"ppf")`, 0.0019531249999999993]]);
  });
});
