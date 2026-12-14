// CHISQ.CONTINGENCY's lambda_ and residuals, and ANOVA2's partial eta squared, against scipy's
// chi2_contingency, statsmodels' Table and anova_lm (the fixture written by
// tests/tools/generate_contingency_extras_reference.py), the argument rules, and properties over
// generated tables. Generated cases print their seed; rerun one with CONTINGENCY_EXTRAS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { valuesOf } from "./formulaColumns.ts";
import { expectReferenceTables, isClose, referenceTables } from "./scipyReference.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { chiSquareContingency } from "../../src/engine/functions/contingency-math.ts";
import { adjustedResiduals, pearsonResiduals } from "../../src/engine/functions/contingency-residuals-math.ts";
import { divergenceTerm, LAMBDA_WORDS } from "../../src/engine/functions/power-divergence-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";

const FIXTURE = "contingency-extras-reference.json";

describe("against scipy's chi2_contingency, statsmodels' Table and anova_lm", () => {
  it("spills every table of the fixture within 1e-9", () => {
    expectReferenceTables(FIXTURE);
  });

  it("covers every lambda_, the residuals and ANOVA2's effect sizes", () => {
    const formulas = referenceTables(FIXTURE).map(({ formula }) => formula);
    [...LAMBDA_WORDS.map((word) => `"${word}"`), '",TRUE)', "=ANOVA2("].forEach((part) =>
      assert.ok(
        formulas.some((formula) => formula.includes(part)),
        part,
      ),
    );
  });
});

const TABLE = [
  [10, 20, 30],
  [6, 9, 17],
];
const spill = (formula: string): unknown[][] => spilledBeside(formula, TABLE);

describe("the defaults", () => {
  it("keep CHISQ.CONTINGENCY's spill: Pearson's statistic and no residuals", () => {
    const plain = spill("=CHISQ.CONTINGENCY(A1:C2)");
    assert.deepEqual(plain, spill('=CHISQ.CONTINGENCY(A1:C2,TRUE,"pearson",FALSE)'));
    assert.deepEqual(plain, spill("=CHISQ.CONTINGENCY(A1:C2,,,)"));
    assert.equal(plain.length, 6);
  });

  it("keep ANOVA2's table, and add one column with effect_sizes", () => {
    const rows = [
      [4, 5, 6],
      [5, 7, 9],
      [6, 6, 8],
      [7, 9, 12],
    ];
    const plain = spilledBeside("=ANOVA2(A1:C4,2)", rows);
    assert.deepEqual(plain, spilledBeside("=ANOVA2(A1:C4,2,FALSE)", rows));
    const effects = spilledBeside("=ANOVA2(A1:C4,2,TRUE)", rows);
    assert.deepEqual(
      effects.map((row) => row.slice(0, -1)),
      plain,
    );
    assert.equal(effects[0]?.at(-1), "partial eta squared");
  });
});

describe("the arguments", () => {
  const cases: [string, string][] = [
    ['=CHISQ.CONTINGENCY({1,2;3,4},TRUE,"bogus")', "#VALUE!"],
    ['=CHISQ.CONTINGENCY({1,2;3,4},TRUE,"pearson","maybe")', "#VALUE!"],
    ['=CHISQ.CONTINGENCY({0,2;3,4},FALSE,"mod-log-likelihood")', "#NUM!"],
    ['=CHISQ.CONTINGENCY({0,2;3,4},FALSE,"neyman")', "#DIV/0!"],
    ['=ANOVA2({1,2;3,4},1,"maybe")', "#VALUE!"],
  ];
  cases.forEach(([formula, expected]) => {
    it(`${formula} is ${expected}`, () => {
      assert.equal(valuesOf([`=INDEX(${formula.slice(1)},1,1)`])[0], expected);
    });
  });

  it("nests the G-test's statistic in INDEX as the spill holds it", () => {
    const formula = 'CHISQ.CONTINGENCY({12,5;3,9},FALSE,"log-likelihood")';
    assert.equal(valuesOf([`=INDEX(${formula},1,2)`])[0], spill(`=${formula}`)[0]?.[1]);
  });
});

const baseSeed = Number(process.env["CONTINGENCY_EXTRAS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 60;
const MAX_COUNT = 50;
// Counts this many times a product of weights are independent up to a perturbation of a few.
const INDEPENDENT_SCALE = 1000;

const tableOf = (random: Random): number[][] => {
  const [rows, columns] = [2 + Math.floor(random() * 3), 2 + Math.floor(random() * 3)];
  return Array.from({ length: rows }, () => Array.from({ length: columns }, () => 1 + Math.floor(random() * MAX_COUNT)));
};
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

describe(`generated tables (seed ${baseSeed}; rerun with CONTINGENCY_EXTRAS_SEED=${baseSeed})`, () => {
  it("give Pearson's statistic as the sum of the squared Pearson residuals", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const observed = tableOf(random);
      const test = chiSquareContingency(observed, false);
      assert.ok(!isSpreadsheetErrorValue(test));
      const squares = sum(
        pearsonResiduals(observed, test.expected)
          .flat()
          .map((residual) => residual ** 2),
      );
      assert.ok(isClose(squares, test.statistic, 1e-9), `${JSON.stringify(observed)}: ${squares} vs ${test.statistic}`);
    });
  });

  it("give adjusted residuals larger in size than Pearson's, of the same sign", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const observed = tableOf(random);
      const test = chiSquareContingency(observed, false);
      assert.ok(!isSpreadsheetErrorValue(test));
      const pearson = pearsonResiduals(observed, test.expected).flat();
      adjustedResiduals(observed, test.expected)
        .flat()
        .forEach((adjusted, at) => {
          const plain = pearson[at] ?? 0;
          assert.ok(Math.abs(adjusted) >= Math.abs(plain) && Math.sign(adjusted) === Math.sign(plain), `${adjusted} vs ${plain}`);
        });
    });
  });

  it("give the Cressie-Read family's statistics close to Pearson's for counts near their expectations", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const [rowWeights, columnWeights] = [tableOf(random)[0] ?? [], tableOf(random)[1] ?? []];
      const nearby = rowWeights.map((row) => columnWeights.map((column) => row * column * INDEPENDENT_SCALE + Math.round((random() - 0.5) * 10)));
      const pearson = chiSquareContingency(nearby, false);
      assert.ok(!isSpreadsheetErrorValue(pearson));
      LAMBDA_WORDS.forEach((word) => {
        const test = chiSquareContingency(nearby, false, divergenceTerm(word));
        assert.ok(!isSpreadsheetErrorValue(test) && isClose(test.statistic, pearson.statistic, 0.05, 1e-3), word);
      });
    });
  });
});
