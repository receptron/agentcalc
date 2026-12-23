/** t, genpareto, genextreme and truncnorm search on the data standardised by their mean and standard deviation, so a
 *  sample whose standard deviation overflows a double has no standardised data: DIST.FIT answers #NUM! for it, free
 *  or with loc held, wherever computing that deviation overflows, its sum of squares included. */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { numpyStd } from "../../src/engine/functions/numpy-sum.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const SEARCHED = ["t", "genpareto", "genextreme", "truncnorm"];
const SAMPLES = 12;
const MOST_EXTRA_VALUES = 6;
const LARGEST = Number.MAX_VALUE;
const seed = Number(process.env["OVERFLOWING_SPREAD_SEED"] ?? Date.now() % 1_000_000);

const fitOf = (sample: number[], family: string, held = ""): unknown =>
  spilledBeside(
    `=DIST.FIT(A1:A${sample.length},"${family}"${held})`,
    sample.map((x) => [x]),
  ).flat()[0];

describe("DIST.FIT on a sample whose standard deviation overflows a double", () => {
  it("answers #NUM! for the issue's sample, and one whose squares are doubles but whose sum is not", () => {
    [
      [-1e308, 0, 0, 0, 0, 0, 1e308],
      [-1e154, 0, 0, 0, 0, 0, 1e154],
    ].forEach((sample) => {
      assert.equal(numpyStd(sample), Number.POSITIVE_INFINITY);
      SEARCHED.forEach((family) => [fitOf(sample, family), fitOf(sample, family, ",0")].forEach((answer) => assert.equal(answer, "#NUM!", family)));
    });
  });

  it(`answers #NUM! for each searched family with loc held at the first value (seed ${seed})`, () => {
    const random = seededRandom(seed);
    const huge = (): number => (random() - 0.5) * 2 * LARGEST;
    const samples = Array.from({ length: SAMPLES }, () => [huge(), huge(), ...Array.from({ length: Math.floor(random() * MOST_EXTRA_VALUES) }, huge)]);
    const overflowing = samples.filter((sample) => !Number.isFinite(numpyStd(sample)));
    assert.ok(overflowing.length > 0, `seed ${seed}`);
    overflowing.forEach((sample) =>
      SEARCHED.forEach((family) => assert.equal(fitOf(sample, family, `,${sample[0] ?? 0}`), "#NUM!", `seed ${seed}: ${family} ${sample.join(",")}`)),
    );
  });

  it("still fits the same sample scaled down until its squared deviations are doubles", () => {
    const sample = [-1e150, 0, 0, 0, 0, 0, 1e150];
    const fit = spilledBeside(
      '=DIST.FIT(A1:A7,"truncnorm")',
      sample.map((x) => [x]),
    );
    assert.ok(
      fit.every((row) => typeof row[1] === "number"),
      JSON.stringify(fit),
    );
  });
});
