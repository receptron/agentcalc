// The test-side unary minus against Excel's recorded answers and, over the band around its zero test,
// against the engine's rule. Rerun with EXCEL_UNARY_MINUS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { unaryMinus } from "../../src/engine/unaryMinus.ts";
import { excelUnaryMinus, ZERO_TEST_BELOW } from "./excelUnaryMinus.ts";
import { stepped } from "./fifteenDigitPairs.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const SMALLEST_NORMAL = 2 ** -1022;
const ULPS_EACH_SIDE = 64;
const DRAWS = 2000;
const EVEN_CHANCE = 1 / 2;
// Around the threshold: from half of it up to one and a half times it.
const LOWEST_THRESHOLD_SHARE = 1 / 2;
// MAX_VALUE raised to a power from -1 up to 1: normal and subnormal magnitudes across the whole range.
const POWER_SPAN = 2;
const baseSeed = Number(process.env["EXCEL_UNARY_MINUS_SEED"] ?? Date.now() % 1_000_000);

const ulpsAround = (value: number): number[] => Array.from({ length: 2 * ULPS_EACH_SIDE + 1 }, (_, step) => stepped(value, step - ULPS_EACH_SIDE));

const signed = (random: Random, magnitude: number): number => (random() < EVEN_CHANCE ? -magnitude : magnitude);

function generatedInputs(random: Random): number[] {
  const edges = [ZERO_TEST_BELOW, SMALLEST_NORMAL, Number.MIN_VALUE].flatMap(ulpsAround);
  const drawn = Array.from({ length: DRAWS }, () => [
    signed(random, random() * SMALLEST_NORMAL),
    signed(random, ZERO_TEST_BELOW * (LOWEST_THRESHOLD_SHARE + random())),
    signed(random, Number.MAX_VALUE ** (POWER_SPAN * random() - POWER_SPAN / 2)),
  ]).flat();
  return [0, -0, Infinity, -Infinity, NaN, ...edges, ...edges.map((value) => -value), ...drawn];
}

describe(`excelUnaryMinus (seed ${baseSeed})`, () => {
  it("matches Excel's recorded answers", () => {
    assert.equal(Math.sign(excelUnaryMinus(Math.exp(-720))), 1);
    assert.equal(Math.sign(excelUnaryMinus(ZERO_TEST_BELOW)), -1);
    assert.equal(Math.sign(excelUnaryMinus(-Number.MIN_VALUE)), 1);
    assert.equal(excelUnaryMinus(1), -1);
  });
  it("agrees with the engine's rule around its zero test", () => {
    generatedInputs(seededRandom(baseSeed)).forEach((value) => {
      assert.ok(Object.is(excelUnaryMinus(value), unaryMinus(value)), `-(${value})`);
    });
  });
});
