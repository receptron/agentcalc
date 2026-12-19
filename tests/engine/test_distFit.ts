// DIST.FIT, KS.1SAMP and the one-sample KS.TEST: each rule both ways, the formulas end to end, and
// properties over generated samples. Rerun a generated case with DIST_FIT_SEED=<seed>.
//
// The example is #1451's, from scipy 1.18.1:
//   python3 -c "import scipy.stats as st; x=[2.1,3.4,1.2,5.6,2.8,4.1,0.9,3.3,2.2,6.8,1.7,2.9];
//     p=st.gamma.fit(x, floc=0); print(p, st.kstest(x, st.gamma.cdf, args=p))"
// tests/engine/test_distFitReference.ts compares generated cases with scipy itself.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { inspect } from "node:util";
import { tiedHalf } from "../../src/engine/functions/cauchy-fit-math.ts";
import { fitDistribution, logLikelihood, testAgainst } from "../../src/engine/functions/distribution-fit-math.ts";
import {
  FIT_FAMILIES,
  logDensity,
  parametersOf,
  standardFamily,
  type FamilyParameters,
  type FitFamily,
} from "../../src/engine/functions/distribution-fit-families.ts";
import { rootOfIncreasing } from "../../src/engine/functions/increasingRoot.ts";
import { isPeakShape, spikeShape } from "../../src/engine/functions/shaped-fits.ts";
import { kolmogorovStatistic, kolmogorovTail } from "../../src/engine/functions/ks-one-sample-math.ts";
import { smirnov } from "../../src/engine/functions/ks-smirnov-math.ts";
import { DIV_ZERO_ERROR, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SAMPLE = [2.1, 3.4, 1.2, 5.6, 2.8, 4.1, 0.9, 3.3, 2.2, 6.8, 1.7, 2.9];
const COLUMN: StoredCellValue[][] = SAMPLE.map((value) => [value]);
/** Within this share of the issue's value (an ulp or two: scipy's libm and brentq's stopping point differ). */
const CLOSE = 1e-14;
/** scipy fits Weibull with floc by a general optimizer, which stops this near the maximum. */
const SCIPY_OPTIMIZER = 1e-4;

const close = (actual: CellValue | undefined, expected: number, tolerance = CLOSE): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected);

/** The five families the issue fitted its sample to. */
const ISSUE_FAMILIES = ["norm", "lognorm", "expon", "gamma", "weibull_min"] as const;

/** The issue's rows: scipy's parameters, loglik, AIC, then the KS p value against them. */
const ISSUE: Record<(typeof ISSUE_FAMILIES)[number], { rows: [string, number][]; pvalue: number }> = {
  norm: {
    rows: [
      ["loc", 3.0833333333333335],
      ["scale", 1.668748699541732],
      ["loglik", -23.17215116483948],
      ["aic", 50.34430232967896],
    ],
    pvalue: 0.7983393517353182,
  },
  lognorm: {
    rows: [
      ["s", 0.5656416578033161],
      ["loc", 0],
      ["scale", 2.651319267557883],
      ["loglik", -21.890416457230497],
      ["aic", 47.780832914460994],
    ],
    pvalue: 0.984702566410786,
  },
  expon: {
    rows: [
      ["loc", 0],
      ["scale", 3.0833333333333335],
      ["loglik", -25.512135154274688],
      ["aic", 53.024270308549376],
    ],
    pvalue: 0.3448790947782481,
  },
  gamma: {
    rows: [
      ["a", 3.470083312750854],
      ["loc", 0],
      ["scale", 0.8885473504349581],
      ["loglik", -21.836148391143798],
      ["aic", 47.672296782287596],
    ],
    pvalue: 0.9960873430995288,
  },
  weibull_min: {
    rows: [
      ["c", 1.9723967652431087],
      ["loc", 0],
      ["scale", 3.494716540519635],
      ["loglik", -22.086593103265276],
      ["aic", 48.17318620653055],
    ],
    pvalue: 0.9533192798594665,
  },
};

/** The issue's sample's AIC under `family`. */
const aic = (family: FitFamily): CellValue | undefined => spilledBeside(`=DIST.FIT(A1:A12, "${family}")`, COLUMN).at(-1)?.[1];
/** The top-left cell `formula` answers beside `rows`. */
const answer = (formula: string, rows: StoredCellValue[][]): CellValue | undefined => spilledBeside(formula, rows)[0]?.[0];

describe("DIST.FIT and KS.1SAMP in a sheet", () => {
  ISSUE_FAMILIES.filter((family) => family !== "weibull_min").forEach((family) => {
    it(`fit ${family} and test against it as the issue's scipy does`, () => {
      const table = spilledBeside(`=DIST.FIT(A1:A12, "${family}")`, COLUMN);
      assert.deepEqual(
        table.map(([name]) => name),
        ISSUE[family].rows.map(([name]) => name),
      );
      ISSUE[family].rows.forEach(([name, value], at) =>
        assert.ok(close(table[at]?.[1], value) || table[at]?.[1] === value, `${name}: ${String(table[at]?.[1])}`),
      );
      const ks = spilledBeside(`=KS.1SAMP(A1:A12, "${family}")`, COLUMN);
      assert.deepEqual(
        ks.map(([name]) => name),
        ["statistic", "pvalue"],
      );
      assert.ok(close(ks[1]?.[1], ISSUE[family].pvalue, 1e-13), String(ks[1]?.[1]));
    });
  });

  it("fit Weibull at the root of its score: near scipy's optimizer and never below its likelihood", () => {
    const table = spilledBeside('=DIST.FIT(A1:A12, "weibull_min")', COLUMN);
    const [shape, , scale, loglik, weibullAic] = table.map((row) => row[1]);
    const issue = ISSUE.weibull_min.rows.map(([, value]) => value);
    assert.ok(close(shape, issue[0] ?? 0, SCIPY_OPTIMIZER) && close(scale, issue[2] ?? 0, SCIPY_OPTIMIZER));
    assert.ok(typeof loglik === "number" && loglik >= (issue[3] ?? 0));
    assert.ok(typeof weibullAic === "number" && typeof loglik === "number" && weibullAic === 4 - 2 * loglik);
  });

  it("name gamma the best of the five by AIC, as the issue says", () => {
    const best = ISSUE_FAMILIES.reduce<FitFamily>((most, family) => (Number(aic(family)) < Number(aic(most)) ? family : most), "norm");
    assert.equal(best, "gamma");
  });

  it("hold loc where it is given, counting one parameter fewer", () => {
    const rows = [[1], [2], [4]];
    const table = spilledBeside('=DIST.FIT(A1:A3, "norm", 1.5)', rows);
    assert.deepEqual(table[0], ["loc", 1.5]);
    assert.ok(close(table[1]?.[1], 1.5) && close(table[2]?.[1], -5.473210923938511));
    assert.ok(close(table[3]?.[1], 2 - 2 * -5.473210923938511));
    const shifted = spilledBeside('=DIST.FIT(A1:A3, "lognorm", -1)', [[0], [1], [2.5]]);
    assert.ok(close(shifted[0]?.[1], 0.5124058611923118) && close(shifted[2]?.[1], 1.9129311827723892, 1e-13));
  });

  it("read the name in any case, skip text, logicals and blanks, and answer a cell's error", () => {
    assert.deepEqual(spilledBeside('=DIST.FIT(A1:A5, "NoRm")', [[1], ["x"], [true], [""], [3]]).slice(0, 2), [
      ["loc", 2],
      ["scale", 1],
    ]);
    assert.deepEqual(spilledBeside('=DIST.FIT(A1:A3, "norm")', [[1], ["=1/0"], [3]]), [["#DIV/0!"]]);
  });

  it("refuse what scipy refuses or cannot fit", () => {
    assert.equal(answer('=DIST.FIT(A1:A1, "norm")', [[1]]), "#DIV/0!");
    ["norm", "lognorm", "gamma", "weibull_min"].forEach((family) => assert.equal(answer(`=DIST.FIT(A1:A3, "${family}")`, [[2], [2], [2]]), "#NUM!", family));
    ["lognorm", "gamma", "weibull_min"].forEach((family) => assert.equal(answer(`=DIST.FIT(A1:A3, "${family}")`, [[0], [1], [2]]), "#NUM!", family));
    assert.equal(answer('=DIST.FIT(A1:A3, "expon")', [[-1], [1], [2]]), "#NUM!");
    assert.equal(answer('=DIST.FIT(A1:A3, "gamma", 1)', [[1], [2], [3]]), "#NUM!");
    assert.equal(answer('=DIST.FIT(A1:A3, "normal")', [[1], [2], [3]]), "#VALUE!");
    assert.equal(answer("=DIST.FIT(A1:A3, )", [[1], [2], [3]]), "#VALUE!");
  });

  it("fit expon with values at loc and all equal, as scipy does", () => {
    assert.deepEqual(spilledBeside('=DIST.FIT(A1:A3, "expon")', [[0], [1], [2]]).slice(0, 2), [
      ["loc", 0],
      ["scale", 1],
    ]);
    assert.deepEqual(spilledBeside('=DIST.FIT(A1:A3, "expon")', [[2], [2], [2]]).slice(0, 2), [
      ["loc", 0],
      ["scale", 2],
    ]);
  });

  it("test against the parameters given, of the wrong count or refused as #NUM!", () => {
    const ks = spilledBeside('=KS.1SAMP(A1:A3, "norm", {0, 1})', [[0.1], [-0.5], [1.2]]);
    assert.ok(close(ks[0]?.[1], 0.3085375387259869) && close(ks[1]?.[1], 0.8629367731074884));
    assert.equal(answer('=KS.1SAMP(A1:A3, "norm", {0, "x", 1})', [[1], [2], [3]]), "#VALUE!");
    assert.equal(answer('=KS.1SAMP(A1:A3, "norm", {0, TRUE})', [[1], [2], [3]]), "#VALUE!");
    assert.equal(
      answer('=KS.1SAMP(A1:A3, "norm", B1:B3)', [
        [1, 0],
        [2, ""],
        [3, 1],
      ]),
      "#VALUE!",
    );
    assert.equal(
      answer('=KS.1SAMP(A1:A3, "norm", B1:B2)', [
        [1, 0],
        [2, "=1/0"],
        [3, ""],
      ]),
      "#DIV/0!",
    );
    assert.equal(formulaValue('=KS.TEST({0.1,-0.5,1.2},"norm",{0,"x",1})'), "#VALUE!");
    const fromCells = spilledBeside('=KS.1SAMP(A1:A3, "norm", B1:B2)', [
      [0.1, 0],
      [-0.5, 1],
      [1.2, ""],
    ]);
    assert.ok(close(fromCells[1]?.[1], 0.8629367731074884), String(fromCells[1]?.[1]));
    assert.equal(spilledBeside('=KS.1SAMP(A1:A3, "norm", {0})', [[1], [2], [3]])[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=KS.1SAMP(A1:A3, "norm", {0, -1})', [[1], [2], [3]])[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=KS.1SAMP(A1:A3, "gamma", {0, 0, 1})', [[1], [2], [3]])[0]?.[0], "#NUM!");
    assert.equal(spilledBeside('=KS.1SAMP(A1:A2, "norm", {0, 1})', [["x"], [""]])[0]?.[0], "#DIV/0!");
  });
});

describe("KS.TEST with a distribution named", () => {
  it("answers the one-sample p value for text naming a distribution, in a cell or written in", () => {
    assert.equal(formulaValue('=KS.TEST({0.1,-0.5,1.2},"NORM",{0,1})'), 0.8629367731074884);
    const rows: StoredCellValue[][] = [
      [0.1, "norm"],
      [-0.5, ""],
      [1.2, ""],
    ];
    assert.equal(spilledBeside("=KS.TEST(A1:A3, B1, {0, 1})", rows)[0]?.[0], 0.8629367731074884);
    assert.ok(close(spilledBeside('=KS.TEST(A1:A12, "gamma")', COLUMN)[0]?.[0], ISSUE.gamma.pvalue, 1e-13));
  });

  it("keeps two samples two samples: a range with a text header, other text, and a third argument", () => {
    assert.equal(formulaValue("=KS.TEST({1,2,3,4},{2,3,4,5})"), 1);
    const rows: StoredCellValue[][] = [
      ["a", "norm"],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
    ];
    assert.equal(spilledBeside("=KS.TEST(A1:A5, B1:B5)", rows)[0]?.[0], 1);
    assert.equal(formulaValue('=KS.TEST({1,2},"normal")'), "#DIV/0!");
    assert.equal(formulaValue("=KS.TEST({1,2,3},{4,5,6},1)"), "#VALUE!");
  });
});

describe("the fitting rules", () => {
  it("find an increasing function's root to the last bit, and none without a sign change", () => {
    const root = rootOfIncreasing((x) => x * x - 2, 1);
    assert.ok(root !== null && Math.abs(root - Math.SQRT2) <= Number.EPSILON * Math.SQRT2, String(root));
    assert.equal(
      rootOfIncreasing((x) => x - 1e300, 1),
      1e300,
    );
    assert.equal(
      rootOfIncreasing(() => -1, 1),
      null,
    );
    assert.equal(
      rootOfIncreasing(() => Number.NaN, 1),
      null,
    );
  });

  it("answer the rule's errors without a sheet", () => {
    assert.equal(fitDistribution([1], "gamma", null), DIV_ZERO_ERROR);
    assert.equal(fitDistribution([1, 1], "weibull_min", null), NUM_ERROR);
    assert.equal(testAgainst([], "norm", [0, 1]), DIV_ZERO_ERROR);
    assert.equal(testAgainst([1, 2], "expon", [0, 1, 2]), NUM_ERROR);
    assert.equal(testAgainst([1, 2], "lognorm", [Number.NaN, 0, 1]), NUM_ERROR);
    assert.equal(parametersOf("norm", [1]), null);
  });
});

describe("the Kolmogorov-Smirnov rules", () => {
  it("measure D as the larger gap above and below the empirical steps", () => {
    assert.equal(kolmogorovStatistic([0.5]), 0.5);
    assert.equal(kolmogorovStatistic([0.1, 0.2, 0.9]), 2 / 3 - 0.2);
    assert.equal(kolmogorovStatistic([0.3, 0.95]), 0.95 - 1 / 2);
  });

  it("give scipy's closed forms at the ends", () => {
    assert.equal(kolmogorovTail(5, 0), 1);
    assert.equal(kolmogorovTail(5, 1), 0);
    assert.equal(kolmogorovTail(5, 0.05), 1);
    assert.equal(kolmogorovTail(1, 0.75), 0.5);
    assert.equal(kolmogorovTail(3, 0.9), 2 * (1 - 0.9) ** 3);
    assert.equal(smirnov(1, 0.3), 0.7);
    assert.equal(smirnov(4, 0), 1);
    assert.equal(smirnov(4, 1), 0);
  });
});

describe("cauchy with half or more of the values tied", () => {
  const halfTied = [2, 2, 2, 5, 9, 14];
  const oneFewer = [2, 2, 3.5, 5, 9, 14];
  /** scipy 1.18.1 cauchy.fit(oneFewer) and cauchy.fit(oneFewer, floc=2): loc, scale and loglik. */
  const SCIPY_FREE = { loc: 3.5028621232447406, scale: 1.9163390935467626, loglik: -17.86250400194885 };
  const SCIPY_HELD = { loc: 2, scale: 1.9082565307617188, loglik: -18.84477113734104 };
  // scipy's Nelder-Mead stops this near the Cauchy's maximum, measured in the scale.
  const SCIPY_SIMPLEX = 1e-2;

  const expectScipy = (loc: number | null, expected: typeof SCIPY_FREE) => {
    const fit = fitDistribution(oneFewer, "cauchy", loc);
    assert.ok("parameters" in fit, inspect(fit));
    const { loc: fittedLoc, scale } = fit.parameters;
    assert.ok(Math.abs(fittedLoc - expected.loc) <= SCIPY_SIMPLEX * expected.scale, `loc ${fittedLoc}`);
    assert.ok(Math.abs(scale - expected.scale) <= SCIPY_SIMPLEX * expected.scale, `scale ${scale}`);
    assert.ok(fit.logLikelihood >= expected.loglik - 1e-12 * Math.abs(expected.loglik), `loglik ${fit.logLikelihood}`);
  };

  it("counts a tie of half or more, at loc when it is held", () => {
    assert.ok(tiedHalf([11.4, 1.2, 11.4], null) && tiedHalf([1, 1, 3, 7], null) && tiedHalf(halfTied, null) && tiedHalf(halfTied, 2));
    assert.ok(!tiedHalf(oneFewer, null) && !tiedHalf(oneFewer, 2) && !tiedHalf(halfTied, 5) && !tiedHalf([1, 2], null) && !tiedHalf([], null));
    assert.ok(!tiedHalf([0, 0, 1, 1], null) && !tiedHalf([0, 0, 0, 1, 1, 1], null) && tiedHalf([0, 0, 1, 1], 0) && tiedHalf([0, 0, 0, 1], null));
  });

  it("fits two values in equal shares on scipy's circle of maxima, and is #NUM! with loc held on one", () => {
    // scipy 1.18.1: cauchy.fit([0, 0, 1, 1]) = (0.5, 0.5); every point of that circle has this loglik.
    const CIRCLE_LOGLIK = -4.5789195433976;
    const fit = fitDistribution([0, 0, 1, 1], "cauchy", null);
    assert.ok("parameters" in fit, inspect(fit));
    assert.ok(fit.logLikelihood >= CIRCLE_LOGLIK - 1e-12 * Math.abs(CIRCLE_LOGLIK), `loglik ${fit.logLikelihood}`);
    assert.equal(fitDistribution([0, 0, 1, 1], "cauchy", 0), NUM_ERROR);
  });

  it("is #NUM! at exactly half tied, free and with loc held on the tie", () => {
    assert.equal(fitDistribution([11.4, 1.2000000000000002, 11.4], "cauchy", null), NUM_ERROR);
    assert.equal(fitDistribution(halfTied, "cauchy", null), NUM_ERROR);
    assert.equal(fitDistribution(halfTied, "cauchy", 2), NUM_ERROR);
    assert.equal(fitDistribution([1, 1, 3, 7], "cauchy", 1), NUM_ERROR);
  });

  it("fits one tie fewer than half as scipy does, free and with loc held on the tie", () => {
    expectScipy(null, SCIPY_FREE);
    expectScipy(2, SCIPY_HELD);
  });
});

const baseSeed = Number(process.env["DIST_FIT_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 60;
const SIZES = [2, 3, 7, 20, 80];
/** How far each free parameter is moved to check the fit is a maximum. */
const NUDGE = 1e-4;

/** A positive sample of `size`, sometimes rounded so that values tie. */
const generatedSample = (random: Random, size: number): number[] =>
  Array.from({ length: size }, () => -Math.log(1 - random()) * (0.5 + random()) * 10).map((x) => (random() < 0.3 ? Math.round(x * 10) / 10 + 0.1 : x));

/** The fit's free parameters, each moved up and down by NUDGE of itself. */
function nudged(family: FitFamily, { shapes, loc, scale }: FamilyParameters): FamilyParameters[] {
  const moves = [1 - NUDGE, 1 + NUDGE];
  const scales = moves.map((move) => ({ shapes, loc, scale: scale * move }));
  const shaped = shapes.flatMap((shape, at) => moves.map((move) => ({ shapes: shapes.with(at, shape * move), loc, scale })));
  const locs = standardFamily(family).fitsLoc ? moves.map((move) => ({ shapes, loc: loc + scale * (move - 1), scale })) : [];
  return [...scales, ...shaped, ...locs];
}

/** A loglik's share of round-off. */
const ROUND_OFF = 1e-12;

// Plus a floor per term: each log-density near 0 still carries an absolute ulp, so a relative bound alone vanishes.
const roundOffOf = (logLikelihoodValue: number, size: number): number => ROUND_OFF * (Math.abs(logLikelihoodValue) + size);

describe("genextreme's spike as the support's lower end closes on the smallest value", () => {
  it("answer #NUM! for a sample whose climbs only reach the spike, with loc free or held on that value", () => {
    // DIST_FIT_SEED=1516 drew this sample: the climb ended at c −2.68 with the scale near 0 and loc at 14.59…;
    // scipy 1.18.1 stops with the support's lower end just below that value too, and polishing from there keeps rising.
    const sample = [19.11513793527293, 14.594522795486322, 42.33178007197233];
    assert.deepEqual(fitDistribution(sample, "genextreme", null), NUM_ERROR);
    assert.deepEqual(fitDistribution(sample, "genextreme", sample[1] ?? Number.NaN), NUM_ERROR);
  });

  it("answer #NUM! where three tied values draw every climb onto the spike", () => {
    const tied = 1000000.5425938368;
    assert.deepEqual(fitDistribution([tied, 1000001.8306096494, 1000000.5459417582, tied, tied], "genextreme", null), NUM_ERROR);
  });

  it("answer #NUM! where the closest pair holds the smallest value and the spike's scale still spans the gap", () => {
    // c −2.78 is below −(n − 1): shrinking loc and scale toward 0 raises the loglik however small the scale.
    assert.deepEqual(fitDistribution([0, 0.0005081007454562537, 1], "genextreme", null), NUM_ERROR);
    assert.deepEqual(fitDistribution([0, 0.0005081007454562537, 1], "genextreme", 0), NUM_ERROR);
  });

  it("keep a peak at a small scale when loc is held below the smallest value, where no spike can form", () => {
    // scipy 1.18.1 finds a strict maximum there, loglik 10.502495, at c −9.32: below −(n − 1), which binds only a
    // loc that can move with the scale.
    const fit = fitDistribution([0, 1], "genextreme", -1e-8);
    assert.ok("parameters" in fit, inspect(fit));
    assert.ok(fit.parameters.scale < 1e-6, inspect(fit));
    assert.ok(Math.abs(fit.logLikelihood - 10.502495) < 1e-6, inspect(fit));
  });
});

describe("genextreme's shape bound, below which only the spike rises", () => {
  it("put the bound at −(n − k)/k for k copies of the smallest value", () => {
    assert.equal(spikeShape([0, 1, 2]), -2);
    assert.equal(spikeShape([5, 5, 5, 6, 9]), -2 / 3);
    assert.equal(spikeShape([3, 1, 2, 1]), -1);
  });

  it("apply the bound with loc free or held on the smallest value, and not with loc held elsewhere", () => {
    const values = [0, 1, 2];
    assert.equal(isPeakShape(-2, values, null), true);
    assert.equal(isPeakShape(-2.000001, values, null), false);
    assert.equal(isPeakShape(-2.000001, values, 0), false);
    assert.equal(isPeakShape(-9, values, -0.5), true);
    assert.equal(isPeakShape(-9, values, 1), true);
    assert.equal(isPeakShape(1.000001, values, -0.5), false);
  });

  it("find that below the bound, halving loc and scale toward the smallest value never lowers the loglik", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const size = 2 + Math.floor(random() * 6);
      const copies = 1 + Math.floor(random() * (size - 1));
      const values = [...Array.from({ length: copies }, () => 0), ...Array.from({ length: size - copies }, () => 0.01 + random() * 10)];
      const c = spikeShape(values) - 1e-3 - random() * 5;
      const scale = 10 ** (random() * 7 - 6);
      const loc = -random() * (scale / -c) - scale / c;
      const loglik = (share: number) =>
        values.reduce((sum, x) => sum + logDensity("genextreme", { shapes: [c], loc: loc * share, scale: scale * share }, x), 0);
      const [now, shrunk] = [loglik(1), loglik(0.5)];
      assert.ok(
        !Number.isFinite(now) || (Number.isFinite(shrunk) && shrunk >= now - roundOffOf(now, values.length)),
        inspect({ values, c, loc, scale, now, shrunk }),
      );
    });
  });
});

describe(`fits and tests over generated samples (seed ${baseSeed})`, () => {
  it("land each fit on a maximum of the likelihood", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const [family, sample] = [pick(random, FIT_FAMILIES), generatedSample(random, pick(random, SIZES))];
      const fit = fitDistribution(sample, family, null);
      if (!("parameters" in fit)) return;
      nudged(family, fit.parameters).forEach((moved) =>
        assert.ok(logLikelihood(family, moved, sample) <= fit.logLikelihood + roundOffOf(fit.logLikelihood, sample.length), `seed ${baseSeed} ${family}`),
      );
    });
  });

  it("allow an ulp per term where the loglik is near 0, as at a two-value cauchy fit", () => {
    // DIST_FIT_SEED=120993 drew a sample like this: a gap near 1/π puts the fitted loglik near 0.
    const sample = [1.6, 1.2816200043183743];
    const fit = fitDistribution(sample, "cauchy", null);
    assert.ok("parameters" in fit, inspect(fit));
    const rises = nudged("cauchy", fit.parameters).map((moved) => logLikelihood("cauchy", moved, sample) - fit.logLikelihood);
    assert.ok(rises.some((rise) => rise > ROUND_OFF * Math.abs(fit.logLikelihood)));
    assert.ok(rises.every((rise) => rise <= roundOffOf(fit.logLikelihood, sample.length)));
  });

  it("answer p values in [0, 1] that never rise as D grows", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const n = pick(random, [1, 2, 5, 30, 140, 141, 900]);
      const ds = Array.from({ length: 8 }, () => random()).toSorted((a, b) => a - b);
      const tails = ds.map((d) => kolmogorovTail(n, d));
      tails.forEach((tail, at) => {
        assert.ok(tail >= 0 && tail <= 1, `seed ${baseSeed} n ${n}`);
        assert.ok(tail <= (tails[at - 1] ?? 1) + 1e-12, `seed ${baseSeed} n ${n} d ${ds[at]}`);
      });
    });
  });
});

/** DIST's truncnorm `kind` at A1 on [A3, A4], then at A2, the four given as cells so no literal is cut to 15 digits. */
const truncnormPair = (kind: string, [first, second, a, b]: number[]): (CellValue | undefined)[] =>
  ["A1", "A2"].map((at) => answer(`=DIST("truncnorm",${at},A3:A4,"${kind}")`, [[first], [second], [a], [b]]));

describe("truncnorm on main's Φ until #336", () => {
  it("answers #NUM! on samples whose likelihood has no maximum, as scipy's fit finds none", () => {
    [
      [1, 2, 3, 3, 4, 5],
      [1, 2, 2, 3, 3, 4],
    ].forEach((sample) =>
      assert.equal(
        answer(
          '=DIST.FIT(A1:A6, "truncnorm")',
          sample.map((x) => [x]),
        ),
        "#NUM!",
        sample.join(","),
      ),
    );
  });

  it("answers main's numbers on an interval whose ends' Φ log alike", () => {
    const cells = [[-0.14919999999999997], [-0.1492], [-0.14919999999999994]];
    const answers = ["pdf", "cdf", "sf"].map((kind) => answer(`=DIST("truncnorm",A1,A2:A3,"${kind}")`, cells));
    assert.deepEqual(answers, [4031763166635233, 1, 0]);
  });

  it("keeps main's order across the doubles where the series' Φ reversed it", () => {
    const [cdfBelow = 0, cdfAbove = 0] = truncnormPair("cdf", [1.579232834917166, 1.5792328349171663, -0.17, 2.7]).map(Number);
    const [sfBelow = 0, sfAbove = 0] = truncnormPair("sf", [-0.29471758654923297, -0.2947175865492329, -0.35, 0.21]).map(Number);
    const [ppfBelow = 0, ppfAbove = 0] = truncnormPair("ppf", [0.496494194042877, 0.49649419404287704, -0.62, 0.63]).map(Number);
    assert.ok(cdfAbove >= cdfBelow, `cdf ${cdfBelow} then ${cdfAbove}`);
    assert.ok(sfAbove <= sfBelow, `sf ${sfBelow} then ${sfAbove}`);
    assert.ok(ppfAbove >= ppfBelow, `ppf ${ppfBelow} then ${ppfAbove}`);
  });
});
