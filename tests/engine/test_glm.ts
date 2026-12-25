// GLM, which Excel does not have. Checked against statsmodels (fixtures/glm-reference.json, from
// tests/tools/generate_glm_reference.py), the argument rules both ways, and generated properties: the
// Poisson family is POISSON.REG, the Gaussian family with the identity link has OLS's coefficients
// and standard errors, a binomial with trials fits as its trials written out as 0/1 rows, and the
// score vanishes at the fit. Generated cases print their seed; rerun one with GLM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { expectTable, isClose, summaryCases } from "./summaryTable.ts";
import { familyOf, FAMILY_NAMES } from "../../src/engine/functions/glm-families.ts";
import { LINKS } from "../../src/engine/functions/glm-links.ts";
import { fitGlm, type GlmData, type GlmModel } from "../../src/engine/functions/glm-math.ts";
import { observedFor } from "../../src/engine/functions/glm-observed-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const cases = summaryCases("glm-reference.json");
// IRLS settles a coefficient to about 1e-11 of its error; a z near 0 carries that as a larger share of itself.
const FIXTURE_TOLERANCE = 1e-8;
const PROPERTY_TOLERANCE = 1e-8;
// The issue writes its figures to six decimals.
const ISSUE_DIGITS = 5e-7;
const XS = [1, 3, 4, 6, 8, 9, 11, 12];
const YS = [2, 5, 4, 9, 7, 12, 10, 15];
const SAMPLE = XS.map((x, index) => [YS[index] ?? 0, x]);
const firstCell = (formula: string, rows: StoredCellValue[][]): CellValue | undefined => spilledBeside(formula, rows)[0]?.[0];
const coefficientsOf = (table: CellValue[][]): CellValue[][] => table.filter((row) => row[0] === "const" || /^x\d+$/u.test(String(row[0])));

describe("against statsmodels", () => {
  it("answers every case of the fixture", () => {
    cases.forEach(({ formula, rows, expected }) => expectTable(formula, rows, expected, FIXTURE_TOLERANCE));
  });

  it("covers every family with each of its links, trials, alpha, no constant, headers and summary FALSE", () => {
    FAMILY_NAMES.forEach((name) =>
      familyOf(name, 1).links.forEach((link) =>
        assert.ok(
          cases.some(({ formula }) => formula.includes(`"${name}","${link}"`)),
          `${name} ${link}`,
        ),
      ),
    );
    ["C1:C", ",20)", ",0.5)", '"log",FALSE', ",TRUE,TRUE,TRUE", ",FALSE)"].forEach((part) =>
      assert.ok(
        cases.some(({ formula }) => formula.includes(part)),
        part,
      ),
    );
  });
});

describe("GLM's arguments", () => {
  it("answers the issue's Gamma coefficients with the log link", () => {
    const table = spilledBeside('=GLM(A1:A8,B1:B8,"gamma","log")', SAMPLE);
    assert.ok(isClose(table[1]?.[1], 0.93027, 0, ISSUE_DIGITS));
    assert.ok(isClose(table[2]?.[1], 0.15074, 0, ISSUE_DIGITS));
  });

  it("fits the Gaussian family with its identity link when both are left out, and links in any case", () => {
    assert.deepEqual(spilledBeside("=GLM(A1:A8,B1:B8)", SAMPLE), spilledBeside('=GLM(A1:A8,B1:B8,"Gaussian","IDENTITY")', SAMPLE));
    assert.deepEqual(spilledBeside('=GLM(A1:A8,B1:B8,"gamma")', SAMPLE), spilledBeside('=GLM(A1:A8,B1:B8,"gamma","inverse")', SAMPLE));
  });

  it("is #VALUE! for an unknown family or link, a link the family does not take, and a parameter it does not take", () => {
    ['"normal"', '"gamma","logit"', '"poisson","probit"', '"gaussian","cloglog"', '"gamma","sqrt"'].forEach((words) =>
      assert.equal(firstCell(`=GLM(A1:A8,B1:B8,${words})`, SAMPLE), "#VALUE!", words),
    );
    assert.equal(firstCell('=GLM(A1:A8,B1:B8,"gamma",,,,,2)', SAMPLE), "#VALUE!");
  });

  it("is #NUM! for outcomes the family does not allow and an alpha that is not above 0", () => {
    const withZero = SAMPLE.map((row, index) => (index === 0 ? [0, row[1] ?? 0] : row));
    assert.equal(firstCell('=GLM(A1:A8,B1:B8,"gamma")', withZero), "#NUM!");
    assert.equal(firstCell('=GLM(A1:A8,B1:B8,"binomial")', SAMPLE), "#NUM!");
    assert.equal(firstCell('=GLM(A1:A8,B1:B8,"binomial",,,,,10)', SAMPLE), "#NUM!");
    assert.equal(firstCell('=GLM(A1:A8,B1:B8,"poisson")', [[-1, 1], ...SAMPLE.slice(1)]), "#NUM!");
    ["0", "-1"].forEach((alpha) => assert.equal(firstCell(`=GLM(A1:A8,B1:B8,"negativebinomial",,,,,${alpha})`, SAMPLE), "#NUM!", alpha));
  });

  it("is #REF! for trials not laid out as known_y, and #NUM! for trials of 0", () => {
    const rows = SAMPLE.map(([y = 0, x = 0]) => [Math.min(y, 3), x, 5]);
    assert.equal(firstCell('=GLM(A1:A8,B1:B8,"binomial",,,,,C1:C7)', rows), "#REF!");
    assert.equal(firstCell('=GLM(A1:A8,B1:B8,"binomial",,,,,0)', rows), "#NUM!");
  });

  it("is #NUM! where the maximum puts a mean on the edge of the family's range", () => {
    const line = [0, 1, 2, 3, 4, 5].map((x) => [x, x]);
    assert.equal(firstCell('=GLM(A1:A6,B1:B6,"poisson","identity")', line), "#NUM!");
    assert.equal(firstCell('=GLM(A1:A6,B1:B6,"negativebinomial","identity")', line), "#NUM!");
  });

  it("leaves an estimated scale undefined with no residual degrees of freedom, and a fixed one answering", () => {
    const pair = [
      [1, 2],
      [3, 4],
    ];
    const errorCells = (table: CellValue[][]): (CellValue | undefined)[] => [
      ...coefficientsOf(table).flatMap((row) => row.slice(2)),
      table.find((row) => row[0] === "Scale")?.[1],
    ];
    ["gaussian", "gamma"].forEach((family) => {
      const table = spilledBeside(`=GLM(A1:A2,B1:B2,"${family}")`, pair);
      assert.ok(
        errorCells(table).every((cell) => cell === "#NUM!"),
        family,
      );
    });
    const poisson = spilledBeside('=GLM(A1:A2,B1:B2,"poisson")', pair);
    assert.ok(coefficientsOf(poisson).every((row) => typeof row[2] === "number"));
  });

  it("keeps the binomial log-likelihood's digits for trials far past a million", () => {
    const [trials, rows] = [1e20, [[5e19], [5e19]]];
    const table = spilledBeside(`=GLM(A1:A2,,"binomial","logit",TRUE,FALSE,TRUE,${trials})`, rows);
    // Each row is C(n, n/2) 2⁻ⁿ, whose log is −½ ln(πn/2) to far below rounding at this n.
    const expected = -Math.log((Math.PI / 2) * trials);
    assert.ok(isClose(table.find((row) => row[0] === "Log-Likelihood")?.[1], expected, PROPERTY_TOLERANCE));
  });

  it("keeps only the header and coefficient rows when summary is FALSE", () => {
    const full = spilledBeside('=GLM(A1:A8,B1:B8,"poisson")', SAMPLE);
    assert.deepEqual(spilledBeside('=GLM(A1:A8,B1:B8,"poisson",,,,FALSE)', SAMPLE), full.slice(0, 3));
  });
});

const baseSeed = Number(process.env["GLM_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 10;

/** n rows of a count-like y and one or two x columns. */
function generated(random: Random, n: number, width: number): number[][] {
  return Array.from({ length: n }, () => {
    const xs = Array.from({ length: width }, () => Math.round((random() * 4 - 2) * 100) / 100);
    const mean = Math.exp(1 + xs.reduce((sum, x, index) => sum + x * (index === 0 ? 0.3 : -0.2), 0));
    return [Math.round(mean * (0.5 + random())), ...xs];
  });
}

const letter = (index: number): string => String.fromCodePoint(("A".codePointAt(0) ?? 0) + index);
const rangeOf = (n: number, width: number): string => `A1:A${n},B1:${letter(width)}${n}`;

describe(`generated data (seed ${baseSeed}; rerun with GLM_SEED=${baseSeed})`, () => {
  it("fits the Poisson family as POISSON.REG, and the Gaussian identity coefficients as OLS", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: TRIALS }).forEach(() => {
      const width = 1 + Math.floor(random() * 2);
      const rows = generated(random, width + 8 + Math.floor(random() * 10), width);
      const range = rangeOf(rows.length, width);
      const poisson = coefficientsOf(spilledBeside(`=GLM(${range},"poisson")`, rows));
      coefficientsOf(spilledBeside(`=POISSON.REG(${range})`, rows)).forEach((row, r) =>
        row.slice(1).forEach((value, c) => assert.ok(isClose(poisson[r]?.[c + 1], Number(value), PROPERTY_TOLERANCE), `seed ${baseSeed} poisson`)),
      );
      const gaussian = coefficientsOf(spilledBeside(`=GLM(${range})`, rows));
      coefficientsOf(spilledBeside(`=OLS(${range})`, rows)).forEach((row, r) =>
        [1, 2].forEach((c) => assert.ok(isClose(gaussian[r]?.[c], Number(row[c]), PROPERTY_TOLERANCE), `seed ${baseSeed} gaussian`)),
      );
    });
  });

  it("fits a binomial with trials as its trials written out as 0/1 rows", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: TRIALS }).forEach(() => {
      const grouped = Array.from({ length: 6 + Math.floor(random() * 5) }, (_, index) => {
        const trials = 2 + Math.floor(random() * 5);
        return [Math.floor(random() * (trials + 1)), index - 2, trials];
      });
      const expanded = grouped.flatMap(([successes = 0, x = 0, trials = 0]) => Array.from({ length: trials }, (_, k) => [k < successes ? 1 : 0, x]));
      const byTrials = coefficientsOf(spilledBeside(`=GLM(${rangeOf(grouped.length, 1)},"binomial",,,,,C1:C${grouped.length})`, grouped));
      const byRows = coefficientsOf(spilledBeside(`=GLM(${rangeOf(expanded.length, 1)},"binomial")`, expanded));
      byRows.forEach((row, r) =>
        [1, 2].forEach((c) => {
          const expected = row[c];
          if (typeof expected === "number") assert.ok(isClose(byTrials[r]?.[c], expected, PROPERTY_TOLERANCE), `seed ${baseSeed + 1}`);
          else assert.equal(byTrials[r]?.[c], expected, `seed ${baseSeed + 1}`);
        }),
      );
    });
  });

  it("leaves no score at the fit, for every family and link that fits, the family's default link always", () => {
    const random = seededRandom(baseSeed + 2);
    FAMILY_NAMES.forEach((name) =>
      familyOf(name, 1).links.forEach((linkName, place) => {
        const rows = generated(random, 30, 1);
        const ys = rows.map(([y = 0]) => (name === "binomial" ? Math.min(y, 10) / 10 : y + (name === "gamma" ? 1 : 0)));
        const data: GlmData = { ys, weights: ys.map(() => 1), design: [ys.map(() => 1), rows.map(([, x = 0]) => x)] };
        const model: GlmModel = { family: familyOf(name, 1), link: LINKS[linkName], mleScale: false, observed: observedFor(name, linkName, 1) };
        const fit = fitGlm(data, model);
        if (!("means" in fit)) {
          assert.notEqual(place, 0, `seed ${baseSeed + 2} ${name} ${linkName} did not fit`);
          return;
        }
        const terms = data.design.map((column) =>
          column.map((x, row) => {
            const mean = fit.means[row] ?? 0;
            return (x * ((ys[row] ?? 0) - mean)) / (model.family.variance(mean) * model.link.slope(mean));
          }),
        );
        terms.forEach((column) => {
          const size = column.reduce((sum, term) => sum + Math.abs(term), 0);
          const score = column.reduce((sum, term) => sum + term, 0);
          assert.ok(Math.abs(score) <= PROPERTY_TOLERANCE * size, `seed ${baseSeed + 2} ${name} ${linkName}: ${score}`);
        });
      }),
    );
  });
});

// #623's counts: y = 1e14·[1, 2, 1, 3, 4, 5] at x = s·[1…6], whose deviance two logarithms near 1e15 once cancelled to.
const LARGE_COUNTS = [1, 2, 1, 3, 4, 5].map((count) => 1e14 * count);
const COUNT_UNITS = [1, 3, 1e-6];
// The fits agree to rounding in every unit, so their deviances do too.
const DEVIANCE_TOLERANCE = 1e-12;
// Small counts, where the direct logarithms are exact enough to check the rearranged form against.
const SMALL_COUNTS = [1, 2, 3, 7];
const SMALL_MEAN_SHARES = [0.25, 0.9, 1, 1.3, 4];
const ALPHAS = [0.01, 0.5, 1, 4];

/** 2·(y·ln(y/μ) − (y + 1/α)·ln((1 + αy)/(1 + αμ))), taken directly. */
const directDeviance = (y: number, mean: number, alpha: number): number =>
  2 * ((y === 0 ? 0 : y * Math.log(y / mean)) - (y + 1 / alpha) * Math.log((1 + alpha * y) / (1 + alpha * mean)));

describe("the negative binomial's deviance", () => {
  it("agrees with the direct logarithms at small counts, and is 2·ln(1 + αμ)/α at a count of 0", () => {
    ALPHAS.forEach((alpha) => {
      const { deviance } = familyOf("negativebinomial", alpha);
      SMALL_COUNTS.forEach((y) =>
        SMALL_MEAN_SHARES.forEach((share) => assert.ok(isClose(deviance(y, y * share, 1), directDeviance(y, y * share, alpha)), `${alpha} ${y} ${share}`)),
      );
      assert.equal(deviance(0, 2, 1), (2 * Math.log1p(alpha * 2)) / alpha);
      assert.equal(deviance(3, 3, 1), 0);
    });
  });

  it("keeps its digits at counts near 1e14, the same in any units of x", () => {
    const totals = COUNT_UNITS.map((units) => {
      const rows = LARGE_COUNTS.map((y, row) => [y, units * (row + 1)]);
      return spilledBeside('=GLM(A1:A6,B1:B6,"negativebinomial")', rows).find((row) => row[0] === "Deviance")?.[1];
    });
    const [first = Number.NaN] = totals.map(Number);
    totals.forEach((total, at) => assert.ok(isClose(total, first, DEVIANCE_TOLERANCE, 0) && first > 0, `${COUNT_UNITS[at]}: ${total}`));
  });
});
