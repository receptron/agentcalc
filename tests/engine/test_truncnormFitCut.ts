// DIST.FIT's truncnorm finished in the user's units: a held loc as given, a and b the smallest and largest value
// standardised by the fit's own loc and scale (so the loglik is finite), and an answer only where that keeps the climb's
// peak and is not below the uniform limit; a restore that lost the peak is #NUM!. Generated cases print their seed; rerun one with TRUNCNORM_CUT_SEED=<seed>.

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
const UNIT_TRIALS = 600;
const UNIT_POWERS = 20;
const FAR_DIGITS = 16;
// A peak beats the uniform limit; rounding may tie them, by at most this share of the limit's size and of one per value.
const LIMIT_SHARE = 1e-9;
const [HALF, DOUBLE] = [0.5, 2];

const loglik = (fit: FamilyParameters, values: number[]): number => values.reduce((sum, x) => sum + logDensity("truncnorm", fit, x), 0);
const cutAt = (values: number[], loc: number, scale: number): FamilyParameters => ({
  shapes: [(Math.min(...values) - loc) / scale, (Math.max(...values) - loc) / scale],
  loc,
  scale,
});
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

const seed = Number(process.env["TRUNCNORM_CUT_SEED"] ?? 431);

describe("DIST.FIT's truncnorm cut", () => {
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

  it("keeps a held loc bit for bit where standardising rounds it", () => {
    const values = [0, 0.3, 0.35, 0.4, 0.4, 0.45, 0.5, 1].map((x) => x * 1e17);
    const fit = SHAPED_FITTERS.truncnorm(values, 10);
    assert.ok(fit !== null);
    assert.equal(fit.loc, 10);
    assert.deepEqual(fit.shapes, [(0 - 10) / fit.scale, (1e17 - 10) / fit.scale]);
  });
});

describe("DIST.FIT's truncnorm answers only a peak its restore keeps", () => {
  it("answers a far held loc's fit only as a peak in the user's units, never one a halved or doubled scale beats", () => {
    [
      { values: [0, 0, 0, 0.5, 1], held: -1e15 },
      { values: [0, 0, 0, 0, 1], held: -8.1e14 },
      { values: [0, 0, 0, 0, 1], held: -5.4e14 },
      { values: [0, 0.3, 0.35, 0.4, 0.4, 0.45, 0.5, 1], held: -6.8e14 },
      { values: [0, 1, 1, 1.5, 1.5, 2, 2, 3], held: 2e14 },
      { values: [0, 1, 1, 1.5, 1.5, 2, 2, 3], held: 1e14 },
    ].forEach(({ values, held }) => {
      const fit = SHAPED_FITTERS.truncnorm(values, held);
      if (fit === null) return;
      const peak = loglik(fit, values);
      assert.ok(isAboveLimit(fit, values), JSON.stringify([held, fit]));
      [HALF, DOUBLE].forEach((factor) => assert.ok(loglik(cutAt(values, held, fit.scale * factor), values) <= peak, JSON.stringify([held, fit, factor])));
    });
  });

  it("answers a free loc that rounds in the restore only where no neighbouring held loc is likelier", () => {
    const base = 2 ** 52;
    [
      [0, ...Array.from({ length: 60 }, () => 1), ...Array.from({ length: 20 }, () => 2)],
      [0, 1, 1, 1, 1, 1, 1, 1, 2, 2],
    ].forEach((offsets) => {
      const values = offsets.map((offset) => base + offset);
      const free = SHAPED_FITTERS.truncnorm(values, null);
      if (free === null) return;
      [base, base + 1, base + 2].forEach((loc) => {
        const held = SHAPED_FITTERS.truncnorm(values, loc);
        assert.ok(
          held === null || loglik(free, values) >= loglik(held, values) - LIMIT_SHARE * Math.abs(loglik(held, values)),
          `${offsets.join(",")} at ${loc}`,
        );
      });
    });
  });
});

describe("DIST.FIT's truncnorm across units and with a far held loc", () => {
  it("answers the same fit in doubled units, the scale doubled, with a held loc far from the data", () => {
    const values = [0, 0.1, 0.2, 1];
    const fit = SHAPED_FITTERS.truncnorm(values, -130000);
    const doubled = SHAPED_FITTERS.truncnorm(
      values.map((x) => 2 * x),
      -260000,
    );
    assert.ok(fit !== null && doubled !== null);
    assert.deepEqual(doubled.shapes, fit.shapes);
    assert.equal(doubled.scale, 2 * fit.scale);
  });

  it("answers a held loc past the climb's old reach alike in doubled units, and refuses alike where no double cut holds the peak", () => {
    [
      { values: [0, 0.1, 0.2, 1], held: -1300000, fits: true },
      { values: [0, 0.498, 0.498, 0.498, 0.498, 0.498, 1], held: -30490000, fits: true },
      { values: [0, ...Array.from({ length: 18 }, () => 5e-7), 1], held: -4402000000, fits: false },
      { values: [0, 1, 1, 1.5, 1.5, 2, 2, 3], held: 3e9 + 3, fits: false },
      { values: [0, 1, 1, 1.5, 1.5, 2, 2, 3], held: 2e14, fits: false },
    ].forEach(({ values, held, fits }) => {
      const [fit, doubled] = [1, 2].map((unit) =>
        SHAPED_FITTERS.truncnorm(
          values.map((x) => x * unit),
          held * unit,
        ),
      );
      assert.equal(fit !== null && doubled !== null, fits, `${held}`);
      assert.equal(doubled === null, fit === null, `${held}`);
      if (fit && doubled) assert.equal(doubled.scale, 2 * fit.scale, `${held}`);
    });
  });

  it(`decides alike in units a power of two apart (seed ${seed})`, () =>
    forTrials(seed, UNIT_TRIALS, (random) => {
      const values = sample(random);
      const held = random() < HELD_SHARE ? (values[0] ?? 0) - random() * Math.abs(values[0] ?? 1) * 10 ** Math.floor(random() * FAR_DIGITS) : null;
      const power = 2 ** (Math.floor(random() * UNIT_POWERS) - UNIT_POWERS / 2);
      const fit = SHAPED_FITTERS.truncnorm(values, held);
      const scaled = SHAPED_FITTERS.truncnorm(
        values.map((x) => x * power),
        held === null ? null : held * power,
      );
      assert.equal(scaled === null, fit === null, JSON.stringify([values, held, power]));
      if (fit !== null && scaled !== null) assert.equal(scaled.scale, fit.scale * power, JSON.stringify([values, held, power]));
    }));
});
