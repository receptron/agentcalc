// DIST.FIT's truncnorm finished in the user's units: a held loc as given, a and b the smallest and largest value
// standardised by the fit's own loc and scale (so the loglik is finite), never below the uniform limit, and a free loc's
// scale no less likely than a refit at that loc. Generated cases print their seed; rerun one with TRUNCNORM_CUT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SHAPED_FITTERS } from "../../src/engine/functions/shaped-fits.ts";
import { logDensity, type FamilyParameters } from "../../src/engine/functions/distribution-fit-families.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const TRIALS = 1500;
const [FEWEST_VALUES, MORE_VALUES] = [4, 8];
const SCALE_POWERS = 40;
const OFFSET_DIGITS = 12;
const HELD_SHARE = 0.3;
// A peak beats the uniform limit; rounding may tie them, by at most this share of the limit's size and of one per value.
const LIMIT_SHARE = 1e-9;

const loglik = (fit: FamilyParameters, values: number[]): number => values.reduce((sum, x) => sum + logDensity("truncnorm", fit, x), 0);
const uniformLimit = (values: number[]): number => -values.length * Math.log(Math.max(...values) - Math.min(...values));
const isAboveLimit = (fit: FamilyParameters, values: number[]): boolean =>
  loglik(fit, values) >= uniformLimit(values) - LIMIT_SHARE * (Math.abs(uniformLimit(values)) + values.length);

/** A sample at a random scale and offset, some values bunched toward the middle, so the restored cut has rounding to lose. */
function sample(random: Random): number[] {
  const spread = 2 ** Math.floor((random() - 0.5) * SCALE_POWERS);
  const offset = (random() - 0.5) * 10 ** Math.floor(random() * OFFSET_DIGITS);
  const count = FEWEST_VALUES + Math.floor(random() * MORE_VALUES);
  return Array.from({ length: count }, () => offset + spread * (random() < 0.5 ? random() : (random() + random() + random()) / 3));
}

describe("DIST.FIT's truncnorm cut", () => {
  const seed = Number(process.env["TRUNCNORM_CUT_SEED"] ?? 431);
  it(`puts a and b on the ends in the user's units, keeps a held loc, and answers no fit below the uniform limit (seed ${seed})`, () => {
    const fitted = { count: 0 };
    forTrials(seed, TRIALS, (random) => {
      const values = sample(random);
      const held = random() < HELD_SHARE ? (values[0] ?? 0) - random() * Math.abs(values[0] ?? 1) : null;
      const fit = SHAPED_FITTERS.truncnorm(values, held);
      if (fit === null) return;
      fitted.count += 1;
      const [least, most] = [Math.min(...values), Math.max(...values)];
      const label = JSON.stringify([values, held]);
      assert.deepEqual(fit.shapes, [(least - fit.loc) / fit.scale, (most - fit.loc) / fit.scale], label);
      assert.ok(Number.isFinite(loglik(fit, values)) && isAboveLimit(fit, values), label);
      if (held !== null) assert.equal(fit.loc, held, label);
    });
    assert.ok(fitted.count > 0);
  });

  it("refuses a climb that ends far below the uniform limit, as a far held loc leaves it", () => {
    [
      { values: [0, 0, 0, 0.5, 1], held: -1e15 },
      { values: [0, 1, 1, 1.5, 1.5, 2, 2, 3], held: 2e14 },
    ].forEach(({ values, held }) => {
      const fit = SHAPED_FITTERS.truncnorm(values, held);
      assert.ok(fit === null || isAboveLimit(fit, values), JSON.stringify([held, fit]));
    });
  });

  it("refits the scale at a free loc that rounded, where that is likelier", () => {
    const base = 2 ** 52;
    const values = [base, ...Array.from({ length: 60 }, () => base + 1), ...Array.from({ length: 20 }, () => base + 2)];
    const free = SHAPED_FITTERS.truncnorm(values, null);
    assert.ok(free !== null);
    const held = SHAPED_FITTERS.truncnorm(values, free.loc);
    assert.ok(held !== null && loglik(free, values) >= loglik(held, values) - LIMIT_SHARE * Math.abs(loglik(held, values)));
  });

  it("keeps a held loc bit for bit where standardising rounds it", () => {
    const values = [0, 0.3, 0.35, 0.4, 0.4, 0.45, 0.5, 1].map((x) => x * 1e17);
    const fit = SHAPED_FITTERS.truncnorm(values, 10);
    assert.ok(fit !== null);
    assert.equal(fit.loc, 10);
    assert.deepEqual(fit.shapes, [(0 - 10) / fit.scale, (1e17 - 10) / fit.scale]);
  });
});
