// BAYES.NORMAL's posterior update where κ0·μ0, κ0·n·(x̄ − μ0)² or 2κn overflows, against mpmath
// (tests/tools/generate_bayes_normal_update_reference.py), and the update rule in both directions.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { doubleStepsBetween } from "./doubleSteps.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { anyDouble, forTrials, pick, type Random } from "./seededRandom.ts";
import { normalPosterior, type NormalPrior } from "../../src/engine/functions/conjugate-posterior-math.ts";
import { updatedMean, updatedShift, type UpdateTerms } from "../../src/engine/functions/normal-posterior-update-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

// mpmath's fields are the exact update rounded once; the rebuilt quotients round a few times.
const FIELD_STEPS = 4;
// The ends carry the t critical value's own rounding as well.
const END_STEPS = 16;
const MAX = Number.MAX_VALUE;
// Near the largest double finite or #NUM! follows the rebuilt shift's and the β sum's roundings, measured within this
// many units of its last place of the threshold MAX + ½ unit; the band pins must lie inside it.
const BAND_UNITS = 4;
const HALF_UNIT = 0.5;
const baseSeed = Number(process.env["UPDATE_SEED"] ?? 312);

type Pin = [name: string, data: number[], prior: [number, number, number, number], level: number, expected: (number | string)[]];

// Printed by generate_bayes_normal_update_reference.py; "#NUM!" marks a field past the largest double.
const PINS: Pin[] = [
  ["issue: κ0·μ0 overflows", [1.0], [10000000000.0, 1e300, 1.0, 1.0], 0.95, [10000000000.0, 1e300, 1.5, 4.999999999e19, 10000000000.0, 10000000000.0]],
  [
    "issue: κ0·n·(x̄ − μ0)² overflows",
    [10000000000.0, 10000000000.0],
    [0.0, 1e300, 1.0, 1.0],
    0.95,
    [1.9999999999999999e-290, 1e300, 2.0, 1e20, -1.963243161477557e-140, 1.963243161477557e-140],
  ],
  ["κ0·μ0 overflows below 0", [1.0], [-10000000000.0, 1e300, 1.0, 1.0], 0.9, [-10000000000.0, 1e300, 1.5, 5.000000001e19, -10000000000.0, -10000000000.0]],
  ["the sum κ0·μ0 + n·x̄ overflows", [1e308], [1e308, 1.5, 1.0, 1.0], 0.95, [1e308, 2.5, 1.5, 1.0, 1e308, 1e308]],
  ["κ0 the largest double", [1.0], [2.0, 1.7976931348623157e308, 1.0, 1.0], 0.95, [2.0, 1.7976931348623157e308, 1.5, 1.5, 2.0, 2.0]],
  [
    "2κn overflows, finite before",
    [1.0],
    [0.0, 1.7976931348623157e308, 1.0, 1.0],
    0.95,
    [5.562684646268003e-309, 1.7976931348623157e308, 1.5, 1.5, -2.3735768903555092e-154, 2.3735768903555092e-154],
  ],
  ["κ0·n overflows at x̄ = μ0", [1.0, 1.0], [1.0, 1e308, 1.0, 1.0], 0.95, [1.0, 1e308, 2.0, 1.0, 1.0, 1.0]],
  ["no data, (x̄ − μ0)² overflows", [], [1e200, 1.0, 1.0, 1.0], 0.95, [1e200, 1.0, 1.0, 1.0, 1e200, 1e200]],
  ["the gap x̄ − μ0 overflows, κ0 subnormal", [1e308], [-1e308, 1e-320, 1.0, 1.0], 0.95, [1e308, 1.0, 1.5, 1.999977734365366e296, 1e308, 1e308]],
  ["the gap overflows, κ0/κn subnormal", [5e307, 5e307, 5e307], [-1.7e308, 1e-310, 1.0, 1.0], 0.95, [5e307, 3.0, 2.5, 2.4199999999999923e306, 5e307, 5e307]],
  [
    "the reference prior, (x̄ − μ0)² overflows",
    [1e160, 1.000000000003e160],
    [0.0, 0.0, -0.5, 0.0],
    0.95,
    [1.0000000000015e160, 2.0, 0.5, 2.2500005352805346e296, 9.999999999824406e159, 1.0000000000205594e160],
  ],
  ["κ0 below 1, (x̄ − μ0)² overflows", [1e200, 1e200], [0.0, 1e-200, 2.0, 3.0], 0.8, [1e200, 2.0, 3.0, 5e199, 1e200, 1e200]],
  [
    "the shift itself past the largest double",
    [1e200, 1e200],
    [0.0, 0.25, 2.0, 3.0],
    0.8,
    [8.888888888888889e199, 2.25, 3.0, "#NUM!", 7.041681403887012e199, 1.0736096373890764e200],
  ],
  ["α0 and β0 tiny, κ0·μ0 overflows", [3.0], [1e100, 1e250, 1e-300, 1e-300], 0.95, [1e100, 1e250, 0.5, 5e199, 1e100, 1e100]],
  ["α0 and β0 huge, κ0·μ0 overflows", [3.0], [1e100, 1e250, 1e300, 1e300], 0.95, [1e100, 1e250, 1e300, 1e300, 1e100, 1e100]],
];

const priorOf = ([mean, kappa, alpha, beta]: Pin[2]): NormalPrior => ({ mean, kappa, alpha, beta });
const isNumbers = (values: (number | string)[]): values is number[] => values.every((value) => typeof value === "number");

describe("BAYES.NORMAL where its update's products overflow, against mpmath", () => {
  PINS.forEach(([name, data, prior, level, expected]) => {
    it(name, () => {
      const found = normalPosterior(data, priorOf(prior), level);
      if (!isNumbers(expected)) return assert.ok(isSpreadsheetErrorValue(found) && found.code === "#NUM!", String(found));
      assert.ok(Array.isArray(found), String(found));
      expected.forEach((value, index) => {
        const steps = doubleStepsBetween(found[index] ?? Number.NaN, value);
        assert.ok(steps <= (index < 4 ? FIELD_STEPS : END_STEPS), `${index}: ${String(found[index])} vs ${value}`);
      });
    });
  });

  it("answers the issue's formulas", () => {
    const row = (formula: string): unknown[] => spilledBeside(formula, [[0]]).flat();
    assert.deepEqual(row("=BAYES.NORMAL({1},1E10,1E300,1,1,0.95)"), normalPosterior([1], priorOf([1e10, 1e300, 1, 1]), 0.95));
    assert.deepEqual(row("=BAYES.NORMAL({1E10,1E10},0,1E300,1,1,0.95)"), normalPosterior([1e10, 1e10], priorOf([0, 1e300, 1, 1]), 0.95));
    assert.equal(row("=BAYES.NORMAL({1},1E10,1E300,1,1,0.95)")[0], 1e10);
    assert.deepEqual(row("=BAYES.NORMAL({1E160,1.000000000003E160})"), normalPosterior([1e160, 1.000000000003e160], priorOf([0, 0, -0.5, 0]), 0.95));
  });
});

type BandPin = [name: string, data: number[], prior: [number, number, number, number], distanceFromMax: number];

// Printed by generate_bayes_normal_update_reference.py: βn's exact distance from the largest double, in its last place.
const BAND_PINS: BandPin[] = [
  ["κ0 ≤ 1, just below the largest double, answers #NUM!", [5.105541152072283e154], [0.0, 0.16, 1.0, 1.0], -0.06775641261377764],
  ["κ0 > 1, below the largest double, answers #NUM!", [2.6749158221504098e154], [0.0, 1.01, 1.0, 1.0], -0.3988865290902787],
  ["κ0 ≤ 1, past the rounding threshold, answers a row", [1.9056075494240355e155], [0.0, 0.01, 1.0, 1.0], 0.7440275763146029],
  ["κ0 > 1, past the rounding threshold, answers a row", [2.6619640401422935e154], [0.0, 1.03, 1.0, 1.0], 0.6590531046938453],
  ["a finite shift whose β sum answers #NUM! below the largest double", [1.5e154], [0.0, 1.3, 1.0, 1.1618235696449242e308], -0.17519318066773173],
  [
    "the widest measured below, answers #NUM!",
    [2.5694882688047358e154, 2.5694882688047358e154, 2.5694882688047358e154, 2.5694882688047358e154],
    [0.0, 0.630390910867136, 1.0, 1.0],
    -1.3667426368178943,
  ],
  [
    "the widest measured past, answers a row",
    [7.50055333167683e154, 7.50055333167683e154],
    [0.0, 0.045980657634790985, 1.0, 5.333636629789259e307],
    1.523780780121536,
  ],
  ["a formula's literals, past the threshold, answer a row", [3.4131461998387e154], [0.0, 0.4464, 1.0, 1.0], 2.2335757918429215],
  ["a formula's literals, below the largest double, answer #NUM!", [6.94404231926147e154, 6.94404231926147e154], [0.0, 0.07745, 1.0, 1.0], -1.1700479887548645],
  ["a nonzero μ0, below the largest double, answers #NUM!", [8.30416088489722e153], [-1.7210858291476e154, 1.23350355512269, 1.0, 1.0], -2.881628270604916],
  [
    "a nonzero μ0, past the rounding threshold, answers a row",
    [4.17706321748062e154],
    [-1.36615977322286e154, 0.132514923426854, 1.0, 1.0],
    4.0510653074588605,
  ],
];

// Engine snapshots, not mpmath claims: what the engine answers for βn inside the band, either side of the threshold.
const BAND_SNAPSHOTS: Record<string, number | string> = {
  "κ0 ≤ 1, just below the largest double, answers #NUM!": "#NUM!",
  "κ0 > 1, below the largest double, answers #NUM!": "#NUM!",
  "κ0 ≤ 1, past the rounding threshold, answers a row": 1.7976931348623157e308,
  "κ0 > 1, past the rounding threshold, answers a row": 1.7976931348623155e308,
  "a finite shift whose β sum answers #NUM! below the largest double": "#NUM!",
  "the widest measured below, answers #NUM!": "#NUM!",
  "the widest measured past, answers a row": 1.7976931348623157e308,
  "a formula's literals, past the threshold, answer a row": 1.7976931348623157e308,
  "a formula's literals, below the largest double, answer #NUM!": "#NUM!",
  "a nonzero μ0, below the largest double, answers #NUM!": "#NUM!",
  "a nonzero μ0, past the rounding threshold, answers a row": 1.7976931348623157e308,
};

describe("BAYES.NORMAL's βn within its rounding band of the largest double", () => {
  // Engine snapshot, not an mpmath claim: βn sums β0, then S/2, then the rebuilt shift, and that order decides the band.
  it("sums βn in its order where the data have a spread", () => {
    const found = normalPosterior([1.510438877993815e154, 1.510466758443422e154], priorOf([0, 1.4777270502410829, 1, 4.1957061989232905e307]), 0.5);
    assert.ok(Array.isArray(found) && Object.is(found[3], 1.3889930358126548e308), String(found));
  });

  it("answers both sides of the band as formulas", () => {
    const row = (formula: string): unknown[] => spilledBeside(formula, [[0]]).flat();
    assert.equal(row("=BAYES.NORMAL({3.4131461998387E154},0,0.4464,1,1,0.95)")[3], MAX);
    assert.deepEqual(row("=BAYES.NORMAL({6.94404231926147E154,6.94404231926147E154},0,0.07745,1,1,0.95)"), ["#NUM!"]);
  });

  BAND_PINS.forEach(([name, data, prior, distanceFromMax]) => {
    it(name, () => {
      assert.ok(Math.abs(distanceFromMax - HALF_UNIT) <= BAND_UNITS, `${distanceFromMax} units from the largest double`);
      const found = normalPosterior(data, priorOf(prior), 0.5);
      const answer = Array.isArray(found) ? found[3] : String(found);
      assert.equal(answer, BAND_SNAPSHOTS[name]);
    });
  });
});

const plainMean = ({ priorMean, priorKappa, count, dataMean, kappa }: UpdateTerms): number => (priorKappa * priorMean + count * dataMean) / kappa;
const plainShift = ({ priorMean, priorKappa, count, dataMean, kappa }: UpdateTerms): number => (priorKappa * count * (dataMean - priorMean) ** 2) / (2 * kappa);
const meanPartsFinite = ({ priorMean, priorKappa, count, dataMean, kappa }: UpdateTerms): boolean =>
  [priorKappa * priorMean + count * dataMean, kappa].every(Number.isFinite);
const shiftPartsFinite = ({ priorMean, priorKappa, count, dataMean, kappa }: UpdateTerms): boolean =>
  [priorKappa * count * (dataMean - priorMean) ** 2, 2 * kappa].every(Number.isFinite);

function drawnTerms(random: Random): UpdateTerms {
  const spread = (): number => pick(random, [4, 60, 400, 1023]);
  const priorKappa = pick(random, [0, Number.MIN_VALUE, MAX, Math.abs(anyDouble(random, spread()))]);
  const count = pick(random, [0, 1, 2, 7, 1000]);
  return { priorMean: anyDouble(random, spread()), priorKappa, count, dataMean: anyDouble(random, spread()), kappa: priorKappa + count };
}

const terms = (priorMean: number, priorKappa: number, count: number, dataMean: number): UpdateTerms => ({
  priorMean,
  priorKappa,
  count,
  dataMean,
  kappa: priorKappa + count,
});

describe("updatedMean and updatedShift, plain or rebuilt", () => {
  it("are each the plain quotient, bit for bit, wherever that quotient's own parts are finite", () => {
    forTrials(baseSeed, 4000, (random) => {
      const drawn = drawnTerms(random);
      if (meanPartsFinite(drawn)) assert.ok(Object.is(updatedMean(drawn), plainMean(drawn)), `seed ${baseSeed}: ${JSON.stringify(drawn)}`);
      if (shiftPartsFinite(drawn)) assert.ok(Object.is(updatedShift(drawn), plainShift(drawn)), `seed ${baseSeed}: ${JSON.stringify(drawn)}`);
    });
  });

  it("keep one quotient plain where only the other is rebuilt", () => {
    const shiftOverflows = terms(0, 1e300, 1, 1e10);
    assert.ok(!shiftPartsFinite(shiftOverflows) && meanPartsFinite(shiftOverflows));
    assert.ok(Object.is(updatedMean(shiftOverflows), 9.999999999999999e-291));
    const meanOverflows = terms(1e10, 1e300, 1, 1e10 + 7);
    assert.ok(!meanPartsFinite(meanOverflows) && shiftPartsFinite(meanOverflows));
    assert.ok(Object.is(updatedShift(meanOverflows), 24.499999999999996));
  });

  it("stay finite and between μ0 and x̄ wherever the plain mean's parts overflow", () => {
    forTrials(baseSeed + 1, 4000, (random) => {
      const drawn = drawnTerms(random);
      if (meanPartsFinite(drawn) || drawn.kappa === 0) return;
      const mean = updatedMean(drawn);
      assert.ok(Number.isFinite(mean), `seed ${baseSeed + 1}: ${JSON.stringify(drawn)}`);
      assert.ok(
        mean >= Math.min(drawn.priorMean, drawn.dataMean) && mean <= Math.max(drawn.priorMean, drawn.dataMean),
        `seed ${baseSeed + 1}: ${JSON.stringify(drawn)}`,
      );
    });
  });

  it("keep the shift finite wherever the plain shift's parts overflow and 2n·h² does not", () => {
    forTrials(baseSeed + 2, 4000, (random) => {
      const drawn = drawnTerms(random);
      if (shiftPartsFinite(drawn) || drawn.kappa === 0) return;
      const halfGap = drawn.dataMean / 2 - drawn.priorMean / 2;
      const shift = updatedShift(drawn);
      if (Number.isFinite(2 * drawn.count * halfGap * halfGap))
        assert.ok(shift >= 0 && Number.isFinite(shift), `seed ${baseSeed + 2}: ${JSON.stringify(drawn)}`);
    });
  });

  it("hold a rebuilt mean at the largest double where its roundings would pass it", () => {
    assert.equal(updatedMean({ priorMean: -9.168234987797809e306, priorKappa: 0, count: 2, dataMean: MAX, kappa: 2 }), MAX);
    assert.equal(updatedMean({ priorMean: 9.168234987797809e306, priorKappa: 0, count: 2, dataMean: -MAX, kappa: 2 }), -MAX);
  });

  // Engine snapshots, not mpmath claims: each order's rounding, which decides the band near the largest double.
  it("keep each rebuilt shift's order of rounding", () => {
    assert.ok(Object.is(updatedShift(terms(0, 1.0360834505409002, 3, 1.4532815768383444e154)), 8.132524770041618e307));
    assert.ok(Object.is(updatedShift(terms(0, 0.1722003907817416, 5, 2.0493133504409342e154)), 3.495550149785821e307));
  });
});

describe("updatedMean and updatedShift at their edges", () => {
  it("leave the prior as it is without data, however far μ0 is from 0", () => {
    [1e200, -MAX, MAX].forEach((priorMean) => {
      [1, 1e-300, Number.MIN_VALUE, 1e300, MAX].forEach((priorKappa) => {
        const empty = terms(priorMean, priorKappa, 0, 0);
        assert.equal(updatedShift(empty), 0, JSON.stringify(empty));
        assert.equal(updatedMean(empty), priorMean, JSON.stringify(empty));
      });
    });
  });

  it("give no shift under the reference prior's κ0 = 0, however large the data", () => {
    assert.equal(updatedShift(terms(0, 0, 2, 1e200)), 0);
    assert.equal(updatedShift(terms(-1e300, 0, 3, 1e300)), 0);
  });

  it("answer NaN where μ0 or x̄ is NaN, and keep 0/0 where κn is 0, as the plain quotients do", () => {
    [terms(Number.NaN, 1e300, 1, 1), terms(1, 1e300, 1, Number.NaN), terms(Number.NaN, 1, 0, 0), terms(0, 0, 0, 0)].forEach((drawn) => {
      assert.ok(Number.isNaN(updatedMean(drawn)), JSON.stringify(drawn));
      if (drawn.count === 0 && drawn.priorKappa === 0) return assert.ok(Number.isNaN(updatedShift(drawn)));
      assert.ok(Number.isNaN(updatedShift(drawn)), JSON.stringify(drawn));
    });
  });

  it("keep a weighted mean whose gap n·(x̄ − μ0)/κn alone passes the largest double", () => {
    const found = updatedMean(terms(-MAX, 1.5, 3, MAX));
    assert.ok(doubleStepsBetween(found, MAX / 3) <= FIELD_STEPS, String(found));
  });

  it("are infinite where the answer itself passes the largest double", () => {
    assert.equal(updatedShift(terms(-1e200, 1, 2, 1e200)), Number.POSITIVE_INFINITY);
    assert.equal(updatedShift(terms(-MAX, MAX, 2, MAX)), Number.POSITIVE_INFINITY);
  });
});

describe("BAYES.NORMAL's update at its edges", () => {
  it("leaves an ordinary prior as it is without data", () => {
    const prior = { mean: 3.25, kappa: 0.7, alpha: 2, beta: 5 };
    const found = normalPosterior([], prior, 0.9);
    assert.ok(Array.isArray(found));
    assert.deepEqual(found.slice(0, 4), [3.25, 0.7, 2, 5]);
  });

  it("keeps #DIV/0! for a NaN prior mean and an improper posterior", () => {
    const isDivZero = (found: unknown): boolean => isSpreadsheetErrorValue(found) && found.code === "#DIV/0!";
    assert.ok(isDivZero(normalPosterior([3], { mean: Number.NaN, kappa: 1, alpha: 1, beta: 1 }, 0.95)));
    assert.ok(isDivZero(normalPosterior([], { mean: 1e200, kappa: 0, alpha: -0.5, beta: 0 }, 0.95)));
  });

  it("answers the smallest κ0, α0 and β0 with data far from μ0", () => {
    const found = normalPosterior([1e200], { mean: -1e200, kappa: Number.MIN_VALUE, alpha: Number.MIN_VALUE, beta: Number.MIN_VALUE }, 0.95);
    assert.ok(Array.isArray(found) && found.every(Number.isFinite), String(found));
    assert.equal(found[0], 1e200);
  });
});
