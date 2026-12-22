// DIST.FIT's polish of t and genextreme candidates (spike-polish.ts): each chart and the room test both ways, and the
// fits against the scipy-polished peaks of tests/tools/generate_spike_fit_reference.py (see that script for how they
// are found). Generated cases print their seed; rerun one with SPIKE_POLISH_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import { fitDistribution } from "../../src/engine/functions/distribution-fit-math.ts";
import type { FamilyParameters } from "../../src/engine/functions/distribution-fit-families.ts";
import { centredChart, endChart, hasRoom, isResolved, polishedPeak, sampleLoglik, type SpikeFamily } from "../../src/engine/functions/spike-polish.ts";
import { isPeakShape } from "../../src/engine/functions/shaped-fits.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { pick, seededRandom } from "./seededRandom.ts";

interface Peak {
  family: SpikeFamily;
  values: number[];
  loc: number | null;
  shape: number;
  fitLoc: number;
  scale: number;
  loglik: number;
}
interface Spike {
  family: SpikeFamily;
  values: number[];
  loc: number | null;
  rises: number[];
  path: number[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((x) => typeof x === "number");
const isFamily = (value: unknown): value is SpikeFamily => value === "t" || value === "genextreme";
const isLoc = (value: unknown): value is number | null => value === null || typeof value === "number";
const isPeak = (value: unknown): value is Peak =>
  isRecord(value) &&
  isFamily(value["family"]) &&
  isNumbers(value["values"]) &&
  isLoc(value["loc"]) &&
  isNumbers([value["shape"], value["fitLoc"], value["scale"], value["loglik"]]);
const isSpike = (value: unknown): value is Spike =>
  isRecord(value) && isFamily(value["family"]) && isNumbers(value["values"]) && isLoc(value["loc"]) && isNumbers(value["rises"]) && isNumbers(value["path"]);

const REFERENCE: unknown = JSON.parse(readFileSync(new URL("./fixtures/spike-fit-reference.json", import.meta.url), "utf8"));
const PEAKS = isRecord(REFERENCE) && Array.isArray(REFERENCE["peaks"]) && REFERENCE["peaks"].every(isPeak) ? REFERENCE["peaks"] : [];
const SPIKES = isRecord(REFERENCE) && Array.isArray(REFERENCE["spikes"]) && REFERENCE["spikes"].every(isSpike) ? REFERENCE["spikes"] : [];

/** Within this share of the loglik's size (and of one per value): the engine's and scipy's polished stops. */
const PEAK_TOLERANCE = 1e-10;
/** A loglik's share of round-off, with a floor per value. */
const ROUND_OFF = 1e-12;
const near = (actual: number, expected: number, size: number, share: number): boolean => Math.abs(actual - expected) <= share * (Math.abs(expected) + size);

/** A genextreme c this close to 0 is near Gumbel. */
const NEAR_GUMBEL = 1e-6;
/** Polishing an answer again raises its loglik by no more than this share (and of one per value): the polish's settling. */
const REPOLISH_SHARE = 1e-10;
/** More values than one call can take as arguments. */
const MANY_VALUES = 300_000;
const ROW_2 = [0, 1, 1 + 1.4678e-11, 1 + 2.9356e-11, 5];
/** main's fits before #116: t's spike on ROW_2, a genextreme climb on [0, 1] with loc held at 5e-7, and one stopped
 *  short of the peak on the first reference sample. */
const MAIN_T_SPIKE: FamilyParameters = { shapes: [0.04740455277781641], loc: 1.000000000014678, scale: 2.404127014805532e-16 };
const MAIN_HELD_SPIKE: FamilyParameters = { shapes: [-8.088596326873766], loc: 5e-7, scale: 0.000004044298234994472 };
const MAIN_SHORT_STOP: FamilyParameters = { shapes: [-10.570470628444667], loc: 1, scale: 10.570635142121022 };

const peakFit = ({ shape, fitLoc, scale }: Peak): FamilyParameters => ({ shapes: [shape], loc: fitLoc, scale });
const firstPeak = (): Peak => {
  const [peak] = PEAKS;
  assert.ok(peak !== undefined, "the reference has peaks");
  return peak;
};

describe("charts about a fit", () => {
  it("start the centred chart at the fit, its loglik the sample's, with a held loc exactly as given", () => {
    const peak = firstPeak();
    const chart = centredChart(peak.family, peak.values, { ...peakFit(peak), loc: 1 + 2 ** -52 }, 1);
    assert.equal(chart.pointAt(chart.start).fit.loc, 1);
    assert.equal(chart.start.length, 2);
    const negativeZero = centredChart(peak.family, peak.values, { ...peakFit(peak), loc: 0 }, -0);
    assert.ok(Object.is(negativeZero.pointAt(negativeZero.start).fit.loc, -0));
    const free = centredChart(peak.family, peak.values, peakFit(peak), null);
    assert.deepEqual(free.pointAt(free.start).fit, peakFit(peak));
    assert.ok(near(free.loglik(free.start), peak.loglik, peak.values.length, ROUND_OFF));
  });

  it("start the end chart at the fit and keep a gap far below the values' rounding", () => {
    const peak = firstPeak();
    const chart = endChart(peak.values, peakFit(peak), peak.loc);
    assert.ok(chart !== null);
    assert.ok(near(chart.loglik(chart.start), peak.loglik, peak.values.length, ROUND_OFF));
    // Held one ulp below 0.1: the end sits below the held loc by less than half that ulp, so loc + scale/c rounds onto loc.
    const held = 0.09999999999999999;
    const tight = { shapes: [-17.72082594136], loc: held, scale: 1.51887194531e-17 };
    const tightChart = endChart([0.1, 0.2], tight, held);
    assert.ok(tightChart !== null && near(tightChart.loglik(tightChart.start), sampleLoglik("genextreme", tight, [0.1, 0.2]), 2, ROUND_OFF));
  });

  it("have no end chart at c = 0, at a c that is no number, or with the end inside the data", () => {
    const values = [0, 1, 2];
    assert.equal(endChart(values, { shapes: [0], loc: 0, scale: 1 }, null), null);
    assert.equal(endChart(values, { shapes: [Number.NaN], loc: 0, scale: 1 }, null), null);
    assert.equal(endChart(values, { shapes: [-1], loc: 1, scale: 0.5 }, null), null);
    assert.equal(endChart(values, { shapes: [1], loc: 1, scale: 0.5 }, null), null);
  });

  it("have no end chart where the end lies far from the data, as near Gumbel", () => {
    const nearGumbel = PEAKS.find((peak) => peak.family === "genextreme" && Math.abs(peak.shape) < NEAR_GUMBEL);
    assert.ok(nearGumbel !== undefined);
    assert.equal(endChart(nearGumbel.values, peakFit(nearGumbel), null), null);
    assert.ok(endChart([0, 1, 2], { shapes: [-1], loc: 1, scale: 1.5 }, null) !== null);
  });

  it("chart a sample too large to spread into one call, on either side", () => {
    const many = Array.from({ length: MANY_VALUES }, (_, i) => i / MANY_VALUES);
    assert.ok(endChart(many, { shapes: [-1], loc: 0.5, scale: 0.75 }, null) !== null);
    assert.ok(endChart(many, { shapes: [1], loc: 0.5, scale: 0.75 }, null) !== null);
  });
});

describe("an end the fit can place", () => {
  it("count genextreme's end as placed only some ulps of its distance to loc off the nearest value", () => {
    const toLoc = 1;
    const fitWithGap = (gap: number) => ({ shapes: [-1], loc: RESOLVED_MIN + toLoc - gap, scale: toLoc });
    assert.equal(isResolved("genextreme", fitWithGap(RESOLVED_FAR_ULPS * Number.EPSILON), [RESOLVED_MIN, RESOLVED_MIN + 1]), true);
    assert.equal(isResolved("genextreme", fitWithGap(RESOLVED_NEAR_ULPS * Number.EPSILON), [RESOLVED_MIN, RESOLVED_MIN + 1]), false);
    assert.equal(isResolved("t", { shapes: [1], loc: 0, scale: 1 }, ROW_2), true);
  });

  it("hold t to no end: a held t fit and its mirror image polish alike", () => {
    const start = { shapes: [1], loc: 0, scale: 1 };
    const mirrored = T_MIRROR.map((x, i) => (i === T_MIRROR.length - 1 ? -x : x));
    [T_MIRROR, mirrored].forEach((values) => assert.notEqual(polishedPeak("t", values, start, 0), null, inspect(values)));
  });
});

describe("room around a fit", () => {
  it("find room at a peak by the support's end and at a genextreme near Gumbel far from 1", () => {
    const peak = firstPeak();
    assert.ok(hasRoom(peak.family, peak.values, peakFit(peak), peak.loc));
    const far = [0, 1, 2, 3, 4, 6.64044].map((x) => x * 1e80);
    const fit = fitDistribution(far, "genextreme", null);
    assert.ok("parameters" in fit && hasRoom("genextreme", far, fit.parameters, null), inspect(fit));
  });

  it("find none where halving the scale or the end's gap leaves the arithmetic", () => {
    assert.equal(hasRoom("t", ROW_2, { shapes: [0.0036523798472188943], loc: 1.000000000014678, scale: 4.936444316119185e-153 }, null), false);
    // Where polishing MAIN_HELD_SPIKE settles: the end's gap to 0 ran out of doubles, and the end sits on 0 itself.
    const floor = { shapes: [-691.4997814790582], loc: 5e-7, scale: 0.00034574989073952913 };
    assert.ok(endChart([0, 1], floor, 5e-7) === null && Number.isFinite(sampleLoglik("genextreme", floor, [0, 1])));
    assert.equal(hasRoom("genextreme", [0, 1], floor, 5e-7), false);
  });

  it("judge room on the fits, not the chart: held just above 0, the end chart resolves a gap no fit can hold", () => {
    const held = 1e-280;
    const fit = { shapes: [-286.78390420901155], loc: held, scale: 2.867839042090116e-278 };
    const chart = endChart([0, 1], fit, held);
    assert.ok(chart !== null && Number.isFinite(chart.loglik([fit.shapes[0] ?? 0, -Math.LN2])));
    assert.equal(hasRoom("genextreme", [0, 1], fit, held), false);
  });

  it("find none where a probe rounds back to the fit itself: the end's gap below 0 is subnormal", () => {
    const held = 1e-306;
    const fit = { shapes: [-317.234374999993], loc: held, scale: 3.1723437499999306e-304 };
    assert.ok(Number.isFinite(sampleLoglik("genextreme", fit, [0, 1])));
    assert.equal(hasRoom("genextreme", [0, 1], fit, held), false);
  });
});

/** The t spike on a repeated value has this many values. */
const REPEATED_SIZE = 3;
/** Where loc's ulp is a sizeable share of the values' spread. */
const FAR_OFFSET = 5e15;
/** t has no peak on evenly spaced values (its df runs to the normal limit), so only genextreme is fitted there. */
const FAR_SAMPLES: [SpikeFamily, number[]][] = [
  ["t", [0, 1, 2, 4, 8, 16]],
  ["genextreme", [0, 1, 2, 4, 8, 16]],
  ["genextreme", [0, 1, 2, 3, 4, 5]],
  ["genextreme", [0, 1, 2, 3, 4, 10, 100]],
  ["genextreme", [0, 1, 4, 5, 6, 7, 9, 10, 10, 11, 12]],
  ["t", [0, 0, 1, 2, 15]],
  ["genextreme", [3, 6, 7, 8, 9, 9, 10, 11]],
  ["genextreme", [2, 5, 1, 7]],
  ["genextreme", [1, 6, 9, 13, 9, 1, 2]],
];
/** Fréchet-shaped samples (quantiles of exp(−x^−1/a) at these a) whose peak with loc held at 1 sits on a ridge where the
 *  end's gap is far finer than the values' distance to loc. */
const RIDGE_HELD = 1;
/** A t candidate at a loc other than the held one, and a remainder a free candidate carries. */
const OFF_HELD = { values: [0, 1, 2, 3, 50], candidate: { shapes: [0.05], loc: 0, scale: 1e-5 }, held: -1 };
const CARRIED_LOW = 1e-17;
const SIGNED_ZERO_RIDGE = [100, 9.89162827795];
/** A far t sample whose carried point keeps a loglik above floor while both fits held at its doubles fall below it. */
const KEPT_CARRIED = { offsets: [2, 3, 4, 0, 1, 2, 3, 7], start: { shapes: [4], loc: 2, scale: 1.5 }, floor: -16.8 };
/** A t sample whose last value, mirrored, leaves every held-at-0 t likelihood as it is. */
const T_MIRROR = [-5.474178435810781, -0.18267581368159952, 0.999999999999998];
/** The smallest value of a pair whose end is placed off it by many ulps, or by a few. */
const [RESOLVED_MIN, RESOLVED_FAR_ULPS, RESOLVED_NEAR_ULPS] = [0, 2 ** 20, 2 ** 4];
/** [size, a] where the peak's end sits well off the smallest value, and where it sits within a few ulps of it. */
const RESOLVED_RIDGES = [
  [100, 9],
  [100, 9.5],
  [120, 10],
  [150, 10.3125],
  [100, 9.89162827795],
  [150, 10.54944244429],
];
const UNRESOLVED_RIDGES = [
  [100, 10.3125],
  [100, 10.65],
  [100, 10.780000000000001],
  [120, 10.65],
  [150, 11.5],
  [120, 11.5],
];
const ridgeSample = ([size = 0, exponent = Number.NaN]: number[]): number[] =>
  Array.from({ length: size }, (_, i) => (-Math.log((i + 0.5) / size)) ** -exponent);
/** A t sample with values far out on both sides, and its peak's loglik. */
const [WIDE_T, WIDE_T_LOGLIK] = [[-1e17, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 1e17], -136.6414255061691];
/** Samples t fits only at their normal limit. */
const FAR_NORMALS = [
  [0, 0, 0, 1, 2, 3, 4, 5, 7],
  [0, 0, 0, 1, 2, 4],
  [0, 0, 1, 2, 5],
  [0, 1, 1, 1, 1, 2, 3, 8, 9, 14],
];
/** Two values t fits only at its normal limit, wherever the loglik or the variance sits. */
const NORMAL_PAIRS = [
  [0, 1],
  [0, 0.48394145],
  [0, 4e-162],
];
/** A held t peak, and the factor its copy is scaled by, past where the variance times 2π overflows. */
const [HELD_T_PEAK, HELD_T_SCALE] = [[1, 1, 12], 1e153];

describe("a candidate answered as itself", () => {
  it("only where the climb started from it: at the held loc, or free with no remainder", () => {
    const elsewhere = polishedPeak("t", OFF_HELD.values, OFF_HELD.candidate, OFF_HELD.held);
    assert.ok(elsewhere === null || elsewhere.loc === OFF_HELD.held, inspect(elsewhere));
    const values = [0, 1, 2, 4, 8, 16];
    const fit = fitDistribution(values, "genextreme", null);
    assert.ok("parameters" in fit, inspect(fit));
    const seen: FamilyParameters[] = [];
    const keeps = (candidate: FamilyParameters): boolean => seen.push(candidate) > 0;
    polishedPeak("genextreme", values, fit.parameters, null, { candidateLow: CARRIED_LOW, keeps });
    assert.ok(!seen.includes(fit.parameters), inspect(seen));
  });

  it("not across the sign of a held zero", () => {
    const values = ridgeSample(SIGNED_ZERO_RIDGE).map((x) => x - RIDGE_HELD);
    const atPlusZero = fitDistribution(values, "genextreme", 0);
    assert.ok("parameters" in atPlusZero, inspect(atPlusZero));
    const answer = polishedPeak("genextreme", values, atPlusZero.parameters, -0);
    assert.ok(answer === null || Object.is(answer.loc, -0), inspect(answer));
  });
});

describe("polishing a candidate", () => {
  it("climb a stop short of the peak onto scipy's polished peak, at the held loc exactly", () => {
    const peak = firstPeak();
    const polished = polishedPeak("genextreme", peak.values, MAIN_SHORT_STOP, 1);
    assert.ok(polished !== null);
    assert.equal(polished.loc, 1);
    assert.ok(near(sampleLoglik("genextreme", polished, peak.values), peak.loglik, peak.values.length, PEAK_TOLERANCE), inspect(polished));
  });

  it("keep nothing of a climb on the spike, t's or genextreme's", () => {
    assert.equal(polishedPeak("t", ROW_2, MAIN_T_SPIKE, null), null);
    assert.equal(polishedPeak("genextreme", [0, 1], MAIN_HELD_SPIKE, 5e-7), null);
  });

  it("keep nothing of a candidate whose charts rise past what a fit can hold", () => {
    const [ended, centred] = SPIKES.filter((spike) => spike.family === "genextreme" && spike.loc === null);
    assert.ok(ended !== undefined && centred !== undefined);
    const fromEnded = { shapes: [-5.040005658316147], loc: 0.03498424423742108, scale: 0.008348897611441697 };
    const fromCentred = { shapes: [-2.817019139072175], loc: -30.70818460639499, scale: 2.0116371198347226e-10 };
    // Polishing may carry the climb onto the spike's floor below genextreme's shape bound, which DIST.FIT then refuses.
    [polishedPeak("genextreme", ended.values, fromEnded, null), polishedPeak("genextreme", centred.values, fromCentred, null)].forEach((peak, i) => {
      const values = (i === 0 ? ended : centred).values;
      assert.ok(peak === null || !isPeakShape(peak.shapes[0] ?? Number.NaN, values, null), inspect(peak));
    });
  });

  it("keep nothing of a t spike each round still raises", () => {
    const repeated = SPIKES.find((spike) => spike.family === "t" && spike.values.length === REPEATED_SIZE);
    assert.ok(repeated !== undefined);
    const candidate = { shapes: [0.06986058987093163], loc: 0.14667771942404395, scale: 3.460322410573461e-17 };
    assert.equal(polishedPeak("t", repeated.values, candidate, null), null);
  });

  it("settle on a held ridge, the end's gap carried between rounds, where polishing again finds nothing higher (at the margin too)", () => {
    RESOLVED_RIDGES.map(ridgeSample).forEach((values) => {
      const fit = fitDistribution(values, "genextreme", RIDGE_HELD);
      assert.ok("parameters" in fit, inspect({ values, fit }));
      const again = polishedPeak("genextreme", values, fit.parameters, RIDGE_HELD);
      assert.ok(again !== null, inspect(fit));
      const rise = sampleLoglik("genextreme", again, values) - fit.logLikelihood;
      assert.ok(rise <= REPOLISH_SHARE * (Math.abs(fit.logLikelihood) + values.length), inspect({ fit, again, rise }));
    });
  });

  it("answer #NUM! on a held ridge whose end sits within the margin of the smallest value", () => {
    UNRESOLVED_RIDGES.map(ridgeSample).forEach((values) => assert.equal(fitDistribution(values, "genextreme", RIDGE_HELD), NUM_ERROR, inspect(values)));
  });

  it("keep nothing of a candidate whose loglik is not finite, or with no rounds left", () => {
    const peak = firstPeak();
    assert.equal(polishedPeak("genextreme", peak.values, { ...peakFit(peak), scale: 0 }, peak.loc), null);
    assert.equal(polishedPeak("t", ROW_2, { shapes: [Number.NaN], loc: 1, scale: 1 }, null), null);
    assert.equal(polishedPeak(peak.family, peak.values, peakFit(peak), peak.loc, { rounds: 0 }), null);
  });

  it("answer only a polished fit that keeps admits", () => {
    const peak = firstPeak();
    assert.equal(polishedPeak(peak.family, peak.values, peakFit(peak), peak.loc, { keeps: () => false }), null);
    assert.notEqual(polishedPeak(peak.family, peak.values, peakFit(peak), peak.loc, { keeps: () => true }), null);
  });

  it("ask keeps again of each fit a double holds, not only of the carried point", () => {
    const values = KEPT_CARRIED.offsets.map((x) => x + FAR_OFFSET);
    const start = { ...KEPT_CARRIED.start, loc: KEPT_CARRIED.start.loc + FAR_OFFSET };
    const keeps = (_fit: FamilyParameters, loglik: number): boolean => loglik > KEPT_CARRIED.floor;
    assert.equal(polishedPeak("t", values, start, null, { keeps }), null);
  });
});

describe("DIST.FIT far from 0, and at its normal limit", () => {
  it("settle far from 0, where an ulp of loc is a sizeable share of the scale: the best peak held at a double about the loc", () => {
    FAR_SAMPLES.forEach(([family, offsets]) => {
      const values = offsets.map((x) => x + FAR_OFFSET);
      const fit = fitDistribution(values, family, null);
      assert.ok("parameters" in fit, inspect({ family, values, fit }));
      const rounding = ROUND_OFF * (Math.abs(fit.logLikelihood) + values.length);
      // No fit holding the answer's loc or either double beside it is higher, and the order of the values does not matter.
      [fit.parameters.loc, nextAfter(fit.parameters.loc, -1), nextAfter(fit.parameters.loc, 1)].forEach((loc) => {
        const atLoc = fitDistribution(values, family, loc);
        assert.ok(!("parameters" in atLoc) || atLoc.logLikelihood - fit.logLikelihood <= rounding, inspect({ fit, atLoc }));
      });
      const reversed = fitDistribution([...values].reverse(), family, null);
      assert.ok("parameters" in reversed && Math.abs(reversed.logLikelihood - fit.logLikelihood) <= rounding, inspect({ fit, reversed }));
      // The answer is a peak with loc held at its double: polished again so, it stays (with loc free it may climb elsewhere).
      const again = polishedPeak(family, values, fit.parameters, fit.parameters.loc);
      assert.ok(again !== null && sampleLoglik(family, again, values) - fit.logLikelihood <= rounding, inspect({ fit, again }));
    });
  });

  it("keep the peak t's search reaches where values far out on both sides dwarf the rest", () => {
    const fit = fitDistribution(WIDE_T, "t", null);
    assert.ok("parameters" in fit && fit.logLikelihood >= WIDE_T_LOGLIK - ROUND_OFF * (Math.abs(WIDE_T_LOGLIK) + WIDE_T.length), inspect(fit));
  });

  it("answer #NUM! far from 0 where t climbs toward its normal limit: the limit is the normal at the mean, which no double need hold", () => {
    FAR_NORMALS.forEach((offsets) => {
      [offsets, offsets.map((x) => x + FAR_OFFSET)].forEach((values) => assert.equal(fitDistribution(values, "t", null), NUM_ERROR, inspect(values)));
    });
    NORMAL_PAIRS.forEach((values) => assert.equal(fitDistribution(values, "t", null), NUM_ERROR, inspect(values)));
  });

  it("compare t with its normal limit in logs: a scaled copy of a held peak keeps its df", () => {
    const [unscaled, scaled] = [HELD_T_PEAK, HELD_T_PEAK.map((x) => x * HELD_T_SCALE)].map((values) => fitDistribution(values, "t", 0));
    assert.ok("parameters" in unscaled && "parameters" in scaled, inspect({ unscaled, scaled }));
    const [df, scaledDf] = [unscaled.parameters.shapes[0] ?? Number.NaN, scaled.parameters.shapes[0] ?? Number.NaN];
    assert.ok(Math.abs(scaledDf - df) <= Math.sqrt(ROUND_OFF) * df, inspect({ unscaled, scaled }));
    const shift = -HELD_T_PEAK.length * Math.log(HELD_T_SCALE);
    assert.ok(Math.abs(scaled.logLikelihood - unscaled.logLikelihood - shift) <= Math.sqrt(ROUND_OFF) * Math.abs(shift), inspect({ unscaled, scaled }));
  });
});

describe("DIST.FIT on scipy's polished peaks", () => {
  it("answer a held −0 as −0", () => {
    (["t", "genextreme"] as const).forEach((family) => {
      const fit = fitDistribution([1, 2, 3, 4, 50], family, -0);
      assert.ok("parameters" in fit && Object.is(fit.parameters.loc, -0), inspect({ family, fit }));
    });
  });

  it("land on each peak, at the held loc exactly", () => {
    assert.ok(PEAKS.length > 0 && SPIKES.length > 0, "the reference reads");
    PEAKS.forEach((peak) => {
      const fit = fitDistribution(peak.values, peak.family, peak.loc);
      assert.ok("parameters" in fit, inspect({ peak, fit }));
      assert.ok(near(fit.logLikelihood, peak.loglik, peak.values.length, PEAK_TOLERANCE), inspect({ peak, fit }));
      if (peak.loc !== null) assert.equal(fit.parameters.loc, peak.loc);
    });
  });

  it("answer #NUM! where scipy's polish runs to the arithmetic's floor and the exact path past it keeps rising", () => {
    SPIKES.forEach((spike) => {
      assert.ok(spike.path.length > 1 && spike.path.every((value, i) => i === 0 || value > (spike.path[i - 1] ?? Infinity)), inspect(spike));
      assert.equal(fitDistribution(spike.values, spike.family, spike.loc), NUM_ERROR, inspect(spike));
    });
  });
});

const seed = Number(process.env["SPIKE_POLISH_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 40;

/** A sample of 3 to 30 values of a heavy or bounded tail, sometimes with a pair a few ulps apart. */
function generatedSample(random: () => number): number[] {
  const size = 3 + Math.floor(random() * 28);
  const tail = pick(random, [-0.4, 0.3, 2]);
  const values = Array.from({ length: size }, () => 10 * (-Math.log(1 - random())) ** -tail);
  const first = values[0] ?? 0;
  return random() < 0.3 ? [...values, first * (1 + 4 * Number.EPSILON)] : values;
}

describe(`fits over generated samples (seed ${seed})`, () => {
  it("answer a fixed point of polishing, at the held loc exactly", () => {
    const random = seededRandom(seed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const [family, values] = [pick(random, ["t", "genextreme"] as const), generatedSample(random)];
      const loc = random() < 0.5 ? null : Math.min(...values) - random();
      const fit = fitDistribution(values, family, loc);
      if (!("parameters" in fit)) return;
      if (loc !== null) assert.equal(fit.parameters.loc, loc, `seed ${seed}`);
      const again = polishedPeak(family, values, fit.parameters, loc);
      assert.ok(again !== null, `seed ${seed} ${inspect({ family, values, loc, fit })}`);
      assert.ok(sampleLoglik(family, again, values) - fit.logLikelihood <= ROUND_OFF * (Math.abs(fit.logLikelihood) + values.length), `seed ${seed}`);
    });
  });
});
