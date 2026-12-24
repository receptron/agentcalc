// truncnorm's quantile where its equation switches part (#550): across 0 between a tail and the mass from 0, and on one
// side of 0 between the lower and upper tail at ½. Adjacent q never give a falling quantile. Pinned pairs that fell, then
// generated intervals scanned across each switch; rerun one with TRUNCNORM_SWITCH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { truncnorm } from "../../src/engine/functions/truncnorm-family.ts";
import { polishedTruncnormQuantile } from "../../src/engine/functions/truncnorm-quantile-math.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const seed = Number(process.env["TRUNCNORM_SWITCH_SEED"] ?? 550);
const TRIALS = 24;
// The q scanned on either side of a switch's estimate, in steps of one double.
const REACH = 24;
// The share of a half's mass below which the root's tail is solved: the quantile module's switch.
const TAIL_SHARE = 0.25;
// On one side of 0 the lower tail is solved up to this q, the upper above it.
const HALF = 0.5;
// Magnitudes the ends are drawn at, from the subnormal edge to beyond the bulk.
const SCALES = [1e-308, 1e-300, 1e-100, 1e-10, 0.01, 0.3, 1, 3, 10];

/** [q, a, b]: a q whose quantile fell below the one at the q just before it. */
const FELL: readonly (readonly [number, number, number])[] = [
  [2 ** -1022 + Number.MIN_VALUE, -2.115740589614298e-308, 0.24],
  [0.7820836506759846, -0.16033495234341125, 1.4954403571297603],
  [0.25000000000000006, -0.00044391831403780646, 9.351040334138571e-102],
  [0.099697299046043, -0.9607261013988061, 9.235862097347091],
  [2.0954555686055534e-9, -6.634611499791318e-12, 0.0007915476992686966],
  [0.5000000000000001, -0.6133447810076177, -0.06096349623985589],
];

const quantiles = (qs: readonly number[], a: number, b: number): number[][] => [
  qs.map((q) => polishedTruncnormQuantile(Number.NaN, q, a, b)),
  qs.map((q) => truncnorm.ppf(q, [a, b])),
];

function assertRising(qs: readonly number[], a: number, b: number, where: string): void {
  quantiles(qs, a, b).forEach((ys) =>
    ys.slice(1).forEach((y, at) => assert.ok(y >= (ys[at] ?? y), `${where}: ${JSON.stringify([qs[at + 1], a, b])}: ${ys[at]} then ${y}`)),
  );
}

/** The doubles from `reach` below q to `reach` above, in order. */
function around(q: number, reach: number): number[] {
  const below = Array.from({ length: reach }).reduce<number[]>((qs) => [nextAfter(qs[0] ?? q, 0), ...qs], [q]);
  return Array.from({ length: reach }).reduce<number[]>((qs) => [...qs, nextAfter(qs[qs.length - 1] ?? q, 1)], below);
}

const scale = (random: Random): number => SCALES[Math.floor(random() * SCALES.length)] ?? 1;

describe("truncnorm's quantile where its equation switches part (#550)", () => {
  it("does not fall at the pairs that fell", () => {
    FELL.forEach(([q, a, b]) => assertRising([nextAfter(q, 0), q], a, b, "pinned"));
  });

  it(`does not fall across either switch on generated intervals (seed ${seed})`, () => {
    forTrials(seed, TRIALS, (random) => {
      const [a, b] = [-random() * scale(random), random() * scale(random)];
      if (!(a < 0 && b > 0)) return;
      const atZero = truncnorm.cdf(0, [a, b]);
      [TAIL_SHARE * atZero, 1 - TAIL_SHARE * (1 - atZero)].filter((q) => q > 0 && q < 1).forEach((q) => assertRising(around(q, REACH), a, b, `seed ${seed}`));
    });
  });

  it(`does not fall across ½ on generated intervals on one side of 0 (seed ${seed})`, () => {
    forTrials(seed + 1, TRIALS, (random) => {
      const [low, width] = [(2 * random() - 1) * scale(random), random() * scale(random)];
      const [a, b] = low < 0 ? [low - width, low] : [low, low + width];
      if (!(a < b) || (a < 0 && b > 0)) return;
      assertRising(around(HALF, REACH), a, b, `seed ${seed + 1}`);
    });
  });
});
