// DIST's arguments and the rules every family keeps, and DIST.FIT's refusals for the location-scale
// families. Values against scipy itself are in test_scipyFamiliesReference.ts.
//   python3 -c "import scipy.stats as st; print(st.norm.cdf([0, 1]), st.gumbel_r.cdf(3, 1, 2), st.expon.ppf(0, 2))"

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calledParameters,
  distributionValue,
  FIT_FAMILIES,
  standardFamily,
  type FamilyParameters,
  type FitFamily,
} from "../../src/engine/functions/distribution-fit-families.ts";
import { fitDistribution } from "../../src/engine/functions/distribution-fit-math.ts";
import { simplexMaximum } from "../../src/engine/functions/simplex-fit-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { expectAll, formulaValue, spilledBeside, valueBelow } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const near = (actual: CellValue, expected: number, tolerance = 1e-14): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected);

describe("DIST's arguments", () => {
  it("answers the density by default, scipy's standard family without params", () => {
    assert.ok(near(formulaValue('=DIST("norm", 0)'), 1 / Math.sqrt(2 * Math.PI)));
    assert.ok(near(formulaValue('=DIST("Logistic", 0, , "CDF")'), 0.5));
    assert.ok(near(formulaValue('=DIST("gumbel_r", 3, {1, 2}, "cdf")'), Math.exp(-Math.exp(-1))));
  });

  it("takes loc and scale off the end of the tuple, and the shape first", () => {
    assert.ok(near(formulaValue('=DIST("laplace", 1, {1})'), 0.5));
    assert.ok(near(formulaValue('=DIST("gamma", 2, {3}, "cdf")'), Number(formulaValue("=GAMMA.DIST(2, 3, 1, TRUE)"))));
    assert.ok(near(formulaValue('=DIST("weibull_min", 2, {1.5, 0, 4}, "sf")'), Math.exp(-((2 / 4) ** 1.5))));
  });

  it("reads one value as a tuple of one, as a one-cell array or reference reads it", () => {
    // scipy 1.18.1: norm.pdf(5, 2), gamma.pdf(1.5, 2), t.cdf(0.5, 30).
    assert.ok(near(formulaValue('=DIST("norm", 5, 2)'), 0.0044318484119380075));
    assert.equal(formulaValue('=DIST("norm", 5, 2)'), formulaValue('=DIST("norm", 5, {2})'));
    assert.equal(spilledBeside('=DIST("norm", 5, A1)', [[2]])[0]?.[0], formulaValue('=DIST("norm", 5, 2)'));
    assert.ok(near(formulaValue('=DIST("gamma", 1.5, 2)'), 0.33469524022264474));
    assert.ok(near(formulaValue('=DIST("t", 0.5, 30, "cdf")'), 0.6896384975574363, 1e-12));
  });

  it("passes on an error given as params, and refuses text or a logical there", () => {
    expectAll([
      ['=DIST("norm", 5, 1/0)', DIV_ZERO_ERROR.code],
      ['=DIST("norm", 5, NA())', "#N/A"],
      ['=DIST("norm", 5, "x")', VALUE_ERROR.code],
      ['=DIST("norm", 5, TRUE)', VALUE_ERROR.code],
      ['=DIST("gamma", 1.5, -1)', NUM_ERROR.code],
    ]);
  });

  it("answers element by element over an array of x", () => {
    const answers = spilledBeside('=DIST("norm", {0, 1}, , "cdf")', [[0]]);
    assert.equal(answers[0]?.[0], 0.5);
    assert.ok(near(answers[0]?.[1] ?? null, 0.8413447460685429));
  });

  it("reads DIST.FIT's spill as the parameters, by name", () => {
    const sample = [[2.1], [3.4], [1.2], [5.6], [2.8], [4.1], [0.9], [3.3]];
    const fitted = spilledBeside('=DIST.FIT(A1:A8, "gumbel_r")', sample);
    const [loc, scale] = [fitted[0]?.[1], fitted[1]?.[1]];
    assert.ok(typeof loc === "number" && typeof scale === "number");
    const expected = Math.exp(-Math.exp(-(4 - loc) / scale));
    assert.ok(near(valueBelow(sample, '=DIST("gumbel_r", 4, DIST.FIT(A1:A8, "gumbel_r"), "cdf")'), expected));
  });
});

describe("DIST's arguments", () => {
  it("refuses what scipy refuses", () => {
    expectAll([
      ['=DIST("gamma", 1)', VALUE_ERROR.code],
      ['=DIST("norm", 1, {0, 1, 2})', VALUE_ERROR.code],
      ['=DIST("norm", 1, {0, "a"})', VALUE_ERROR.code],
      ['=DIST("norm", 1, {"loc", #DIV/0!; "scale", 1})', DIV_ZERO_ERROR.code],
      ['=DIST("norm", 1, {"loc", 0; "scale", "x"})', VALUE_ERROR.code],
      ['=DIST("normal", 1)', VALUE_ERROR.code],
      ['=DIST("norm", 1, , "pmf")', VALUE_ERROR.code],
      ['=DIST("norm", "x")', VALUE_ERROR.code],
      ['=DIST("norm", 1, {0, 0})', NUM_ERROR.code],
      ['=DIST("cauchy", 1, {0, -1})', NUM_ERROR.code],
      ['=DIST("lognorm", 1, {0})', NUM_ERROR.code],
      ['=DIST("norm", 1, {0, #DIV/0!})', DIV_ZERO_ERROR.code],
      ['=DIST("norm", 1.5, , "ppf")', NUM_ERROR.code],
      ['=DIST("norm", -0.1, , "ppf")', NUM_ERROR.code],
      ['=DIST("norm", 0, , "ppf")', NUM_ERROR.code],
      ['=DIST("gamma", 0, {0.5})', NUM_ERROR.code],
    ]);
  });

  it("answers outside the support as scipy does: density 0, CDF 0 or 1, the support's ends at q 0 and 1", () => {
    expectAll([
      ['=DIST("rayleigh", -1)', 0],
      ['=DIST("uniform", 2, {0, 1})', 0],
      ['=DIST("uniform", 1, {0, 1})', 1],
      ['=DIST("uniform", 2, , "cdf")', 1],
      ['=DIST("uniform", 2, , "sf")', 0],
      ['=DIST("expon", -1, , "cdf")', 0],
      ['=DIST("expon", -1, , "sf")', 1],
      ['=DIST("expon", 0, {2}, "ppf")', 2],
      ['=DIST("uniform", 1, {3, 4}, "ppf")', 7],
      ['=DIST("triang", 3, {0.5, 0, 2})', 0],
      ['=DIST("pareto", 0.5, {2})', 0],
      ['=DIST("truncnorm", 2, {-1, 1})', 0],
      ['=DIST("truncnorm", 1, {-1, 1}, "cdf")', 1],
      ['=DIST("truncnorm", 1, {-1, 1}, "ppf")', 1],
    ]);
  });

  it("keeps scipy's sign for genextreme's c: c > 0 is bounded above at loc + scale/c, c < 0 below", () => {
    expectAll([
      ['=DIST("genextreme", 2.5, {0.5}, "cdf")', 1],
      ['=DIST("genextreme", 2.5, {0.5})', 0],
      ['=DIST("genextreme", 1, {0.5}, "ppf")', 2],
      ['=DIST("genextreme", -2.5, {-0.5}, "cdf")', 0],
      ['=DIST("genextreme", 0, {-0.5}, "ppf")', -2],
      ['=DIST("genpareto", 3, {-0.5})', 0],
    ]);
  });
});

describe("DIST's arguments", () => {
  it("refuses the shapes scipy refuses", () => {
    expectAll([
      ['=DIST("truncnorm", 0, {1, 1})', NUM_ERROR.code],
      ['=DIST("truncnorm", 0, {2, 1})', NUM_ERROR.code],
      ['=DIST("triang", 0.5, {1.5})', NUM_ERROR.code],
      ['=DIST("triang", 0.5, {-0.1})', NUM_ERROR.code],
      ['=DIST("t", 0, {0})', NUM_ERROR.code],
      ['=DIST("pareto", 2, {-1})', NUM_ERROR.code],
      ['=DIST("truncnorm", 0, {-1})', VALUE_ERROR.code],
    ]);
  });
});

const baseSeed = Number(process.env["DIST_FAMILIES_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 300;
/** ppf(cdf(x)) returns x within this share of the scale: the quantile is as flat as the CDF is steep. */
const ROUND_TRIP = 1e-8;
/** cdf + sf is 1 within a few ulps. */
const COMPLEMENT = 1e-14;
/** The density is the CDF's slope; a central difference over STEP of the scale (or of the distance to the
 *  nearest end of the support or kink of the density, when nearer than the scale) agrees this closely. */
const [STEP, SLOPE] = [1e-5, 1e-6];
/** Standardised points inside the support where the density has a corner and is no derivative. */
const CORNERS: Partial<Record<FitFamily, readonly number[]>> = { laplace: [0] };

/** The central difference's half-step at x: STEP of the scale, shrunk near an end of the support or a bend. */
function slopeStep(family: FitFamily, parameters: FamilyParameters, x: number): number {
  return STEP * parameters.scale * roomAround(family, parameters.shapes, (x - parameters.loc) / parameters.scale);
}

/** Whether [x − h, x + h] reaches a corner, where a difference averages two slopes and matches neither. */
function straddlesCorner(family: FitFamily, parameters: FamilyParameters, x: number, h: number): boolean {
  return (CORNERS[family] ?? []).some((corner) => Math.abs(x - (parameters.loc + corner * parameters.scale)) <= h);
}

/** The CDF's slope over [x − h, x + h], divided by the step the doubles actually span (not 2h); null across a corner. */
function cdfSlope(family: FitFamily, parameters: FamilyParameters, x: number): number | null {
  const h = slopeStep(family, parameters, x);
  if (straddlesCorner(family, parameters, x, h)) return null;
  const [lo, hi] = [x - h, x + h];
  return (distributionValue("cdf", family, parameters, hi) - distributionValue("cdf", family, parameters, lo)) / (hi - lo);
}

/** Shapes each family takes: triang's mode in [0, 1], genpareto's and genextreme's c of either sign,
 *  truncnorm's a < b, any other shape in (0.3, 6). */
function randomShapes(random: () => number, family: FitFamily): number[] {
  if (family === "triang") return [random()];
  if (family === "genpareto" || family === "genextreme") return [random() * 1.8 - 0.9];
  if (family === "truncnorm") {
    const a = random() * 6 - 4;
    return [a, a + 0.1 + random() * 5];
  }
  return standardFamily(family).shapes.map(() => 0.3 + random() * 5.7);
}

/** A random tuple for `family`: its shapes, loc in (−10, 10), scale in (0.1, 10). */
const randomTuple = (random: () => number, family: FitFamily): number[] => [...randomShapes(random, family), random() * 20 - 10, 0.1 + random() * 9.9];

/** How far the standardised y is from the nearest finite end of the support or the triang's mode, where the density bends. */
function roomAround(family: FitFamily, shapes: readonly number[], y: number): number {
  const marks = [...standardFamily(family).support(shapes), ...(family === "triang" ? shapes : [])];
  return marks.filter(Number.isFinite).reduce((room, mark) => Math.min(room, Math.abs(y - mark)), 1);
}

describe(`every family's values over generated parameters (seed ${baseSeed})`, () => {
  it("keeps ppf(cdf(x)) = x, cdf + sf = 1 and the density the CDF's slope", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const family = pick(random, FIT_FAMILIES);
      const parameters = calledParameters(family, randomTuple(random, family));
      assert.ok(parameters !== null);
      const x = distributionValue("ppf", family, parameters, 0.02 + random() * 0.96);
      const [cdf, sf] = [distributionValue("cdf", family, parameters, x), distributionValue("sf", family, parameters, x)];
      const label = `seed ${baseSeed} ${family} x=${x}`;
      assert.ok(Math.abs(distributionValue("ppf", family, parameters, cdf) - x) <= ROUND_TRIP * parameters.scale, label);
      assert.ok(Math.abs(cdf + sf - 1) <= COMPLEMENT, label);
      const slope = cdfSlope(family, parameters, x);
      if (slope !== null) assert.ok(Math.abs(slope - distributionValue("pdf", family, parameters, x)) <= SLOPE * Math.max(1, slope), label);
    });
  });
});

describe("the density-slope check's own rules", () => {
  // DIST_FAMILIES_SEED=299148 drew this lognorm a hair above loc, where x ± h round to neighbours of x.
  const lognorm = { shapes: [5.357841046527028], loc: -8.457086621783674, scale: 2.128963287570514 };
  const nearLoc = -8.457037876156637;
  const SCIPY_PDF = 209.14066162635683; // scipy 1.18.1: lognorm(s, loc, scale).pdf(nearLoc)

  it("divides by the step the doubles span: 2h there misses the density that scipy gives", () => {
    const pdf = distributionValue("pdf", "lognorm", lognorm, nearLoc);
    assert.ok(near(pdf, SCIPY_PDF));
    const h = slopeStep("lognorm", lognorm, nearLoc);
    const rise = distributionValue("cdf", "lognorm", lognorm, nearLoc + h) - distributionValue("cdf", "lognorm", lognorm, nearLoc - h);
    assert.ok(Math.abs(rise / (2 * h) - pdf) > SLOPE * pdf);
    assert.ok(Math.abs((cdfSlope("lognorm", lognorm, nearLoc) ?? Number.NaN) - pdf) <= SLOPE * pdf);
  });

  it("skips a difference across laplace's corner at loc and keeps every other", () => {
    // DIST_FAMILIES_SEED=652 drew this laplace with x a few millionths of the scale from loc.
    const tuple = [-7.221216661855578, 2.216705786320381];
    const [laplace, norm] = [calledParameters("laplace", tuple), calledParameters("norm", tuple)];
    assert.ok(laplace !== null && norm !== null);
    assert.equal(cdfSlope("laplace", laplace, -7.221213697937978), null);
    assert.notEqual(cdfSlope("laplace", laplace, -7.2), null);
    assert.notEqual(cdfSlope("norm", norm, norm.loc), null);
  });
});

describe("t's log-density", () => {
  it("stays finite where the density underflows, as scipy's t.logpdf does", () => {
    // scipy 1.18.1: t.logpdf(x, df) for each [x, df]; the first two have pdf 0.
    const cases: [number, number, number][] = [
      [1e20, 30, -1375.8114685659239],
      [1e6, 100, -1163.7269104585862],
      [2.5, 7, -3.506883764079048],
    ];
    cases.forEach(([x, df, scipy]) => assert.ok(near(standardFamily("t").logDensity(x, [df]), scipy, 1e-12), `t.logpdf(${x}, ${df})`));
  });

  it("has no fit for tails no heavier than the normal's, where df would grow without end", () => {
    // scipy 1.18.1's t.fit stops at df ≈ 3.6e10 here, a loglik no higher than the normal limit's.
    assert.equal(spilledBeside('=DIST.FIT(A1:A3, "t")', [[-1], [0], [1]])[0]?.[0], NUM_ERROR.code);
  });
});

/** scipy's simplex stops this near the peak it climbs to. */
const SCIPY_SIMPLEX = 1e-3;

describe("the shaped families' peaks", () => {
  it("climbs from a start that is 0 up to rounding, which scipy's first step would leave flat", () => {
    const [x = Number.NaN] = simplexMaximum(([v = 0]) => -((v - 1) ** 2), [[1e-16]]) ?? [];
    assert.ok(Math.abs(x - 1) < SCIPY_SIMPLEX, `${x}`);
  });

  it("has no genpareto fit where the likelihood climbs toward c = -1", () => {
    // scipy 1.18.1's genpareto.fit(x, floc=0) stops at c ≈ -1.55, past -1 where one density grows without bound.
    assert.equal(fitDistribution([2.1, 6.875109553126851], "genpareto", null), NUM_ERROR);
  });

  it("takes no t fit from the spike at a value, where the likelihood has no bound", () => {
    // scipy 1.18.1's t.fit: the normal limit (df ≈ 3e8) for the first, the spike itself (scale ≈ 8e-19) for the second.
    assert.equal(fitDistribution([35.65581980550506, 35.1, 0.8842032233447814], "t", null), NUM_ERROR);
    assert.equal(fitDistribution([12.676429694245728, 1.1143002048944655, 1.1], "t", null), NUM_ERROR);
  });

  it("keeps t's peak that spans the values, as scipy's", () => {
    const sample = [0.9212532959161729, 60.29463987824233, 12.404642415259158, 0.7, 0.6866140181540692, 11.020355074497147, 4.699999999999999];
    // scipy 1.18.1: t.fit(sample) and the sum of t.logpdf there.
    const [scipy, scipyLoglik] = [[0.1820685449784406, 0.695941138545284, 0.01579566177295595], -23.320512201622204];
    const fit = fitDistribution(sample, "t", null);
    assert.ok("tuple" in fit);
    fit.tuple.forEach((value, at) => assert.ok(near(value, scipy[at] ?? Number.NaN, SCIPY_SIMPLEX), `${at}: ${value}`));
    assert.ok(fit.logLikelihood >= scipyLoglik);
  });
});

describe("DIST.FIT's location-scale families", () => {
  const sample = [[2.1], [3.4], [1.2], [5.6], [2.8], [4.1], [0.9], [3.3], [2.2], [6.8], [1.7], [2.9]];

  it("spills loc and scale, loglik and aic, counting loc only where it was fitted", () => {
    ["cauchy", "laplace", "logistic", "uniform", "gumbel_r", "gumbel_l"].forEach((family) => {
      const table = spilledBeside(`=DIST.FIT(A1:A12, "${family}")`, sample);
      assert.deepEqual(
        table.map(([name]) => name),
        ["loc", "scale", "loglik", "aic"],
        family,
      );
      assert.equal(table[3]?.[1], 4 - 2 * Number(table[2]?.[1]), family);
      const held = spilledBeside(`=DIST.FIT(A1:A12, "${family}", 0.5)`, sample);
      assert.deepEqual([held[0]?.[1], held[3]?.[1]], [0.5, 2 - 2 * Number(held[2]?.[1])], family);
    });
    const rayleigh = spilledBeside('=DIST.FIT(A1:A12, "rayleigh")', sample);
    assert.deepEqual([rayleigh[0]?.[1], rayleigh[3]?.[1]], [0, 2 - 2 * Number(rayleigh[2]?.[1])]);
  });

  it("fits laplace, uniform and rayleigh in scipy's closed forms", () => {
    const laplace = spilledBeside('=DIST.FIT(A1:A12, "laplace")', sample);
    assert.ok(near(laplace[0]?.[1] ?? null, 2.85) && near(laplace[1]?.[1] ?? null, sample.reduce((sum, [x = 0]) => sum + Math.abs(x - 2.85), 0) / 12));
    const uniform = spilledBeside('=DIST.FIT(A1:A12, "uniform")', sample);
    assert.deepEqual([uniform[0]?.[1], uniform[1]?.[1]], [0.9, 6.8 - 0.9]);
    const rayleigh = spilledBeside('=DIST.FIT(A1:A12, "rayleigh")', sample);
    assert.ok(near(rayleigh[1]?.[1] ?? null, Math.sqrt(sample.reduce((sum, [x = 0]) => sum + x * x, 0) / 24)));
  });

  it("refuses data it cannot fit", () => {
    const equal = [[3], [3], [3]];
    // expon's and rayleigh's scale with loc held is a mean, which equal values still have.
    FIT_FAMILIES.filter((family) => family !== "expon" && family !== "rayleigh").forEach((family) =>
      assert.equal(spilledBeside(`=DIST.FIT(A1:A3, "${family}")`, equal)[0]?.[0], NUM_ERROR.code, family),
    );
    assert.equal(spilledBeside('=DIST.FIT(A1:A12, "rayleigh", 1)', sample)[0]?.[0], NUM_ERROR.code);
    assert.equal(spilledBeside('=DIST.FIT(A1:A12, "uniform", 1)', sample)[0]?.[0], NUM_ERROR.code);
    assert.equal(spilledBeside('=DIST.FIT(A1:A4, "cauchy", 1)', [[1], [1], [1], [5]])[0]?.[0], NUM_ERROR.code);
    assert.equal(spilledBeside('=DIST.FIT(A1:A1, "logistic")', [[1]])[0]?.[0], DIV_ZERO_ERROR.code);
  });
});
