// DIST.FIT's truncnorm cut, formed again in the user's units: a and b are the smallest and largest value standardised by
// the fit's own loc and scale, so the density's support holds every value and the loglik is finite. Generated cases
// print their seed; rerun one with TRUNCNORM_CUT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SHAPED_FITTERS } from "../../src/engine/functions/shaped-fits.ts";
import { logDensity } from "../../src/engine/functions/distribution-fit-families.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const TRIALS = 1500;
const [FEWEST_VALUES, MORE_VALUES] = [4, 8];
const SCALE_POWERS = 40;
const OFFSET_DIGITS = 12;
const HELD_SHARE = 0.3;

/** A sample at a random scale and offset, some values bunched toward the middle, so the restored cut has rounding to lose. */
function sample(random: Random): number[] {
  const spread = 2 ** Math.floor((random() - 0.5) * SCALE_POWERS);
  const offset = (random() - 0.5) * 10 ** Math.floor(random() * OFFSET_DIGITS);
  const count = FEWEST_VALUES + Math.floor(random() * MORE_VALUES);
  return Array.from({ length: count }, () => offset + spread * (random() < 0.5 ? random() : (random() + random() + random()) / 3));
}

describe("DIST.FIT's truncnorm cut", () => {
  const seed = Number(process.env["TRUNCNORM_CUT_SEED"] ?? 431);
  it(`puts a and b on the smallest and largest value in the user's units, so every fit's loglik is finite (seed ${seed})`, () => {
    const fitted = { count: 0 };
    forTrials(seed, TRIALS, (random) => {
      const values = sample(random);
      const held = random() < HELD_SHARE ? (values[0] ?? 0) - random() * Math.abs(values[0] ?? 1) : null;
      const fit = SHAPED_FITTERS.truncnorm(values, held);
      if (fit === null) return;
      fitted.count += 1;
      const [least, most] = [Math.min(...values), Math.max(...values)];
      assert.deepEqual(fit.shapes, [(least - fit.loc) / fit.scale, (most - fit.loc) / fit.scale], JSON.stringify(values));
      const loglik = values.reduce((sum, x) => sum + logDensity("truncnorm", fit, x), 0);
      assert.ok(Number.isFinite(loglik), JSON.stringify([values, held]));
    });
    assert.ok(fitted.count > 0);
  });
});
