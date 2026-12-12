// GARCH against the arch package 9.0.0 (tests/tools/generate_garch_reference.py). At arch's own parameters the
// filter, log-likelihood and forecasts match to rounding; the fit is pinned by its log-likelihood against arch's
// optimum refined to a tight tolerance, not by the digits of its parameters. The robust standard errors are
// finite differences of sums, so they agree only within that noise. Then the argument rules both ways, and
// generated properties, which print their seed; rerun them with GARCH_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { indexToColumn } from "../../src/engine/parser.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { constrained, garchCovariance, unconstrained } from "../../src/engine/functions/garch-fit-math.ts";
import { garchData, garchForecasts, garchLogLikelihood, garchVariances, type GarchSpec } from "../../src/engine/functions/garch-math.ts";
import { isObject } from "./referenceTableCase.ts";
import { referenceCases } from "./referenceFixture.ts";
import { forTrials, type Random } from "./seededRandom.ts";

// At arch's parameters: the same arithmetic in another order.
const ROUNDING = 1e-12;
// The fit's log-likelihood against arch's tight optimum, absolutely.
const OPTIMUM = 1e-6;
// What depends on where the search stopped (parameters, volatility, forecasts), relatively.
const SEARCH = 1e-2;
// The standard errors: statsmodels' second differences of a sum of hundreds of terms magnify its rounding.
const DIFFERENCES = 1e-3;
const SEED = Number(process.env["GARCH_SEED"] ?? 1602);
const TRIALS = 4;

interface GarchCase {
  returns: number[];
  p: number;
  q: number;
  dist: "normal" | "t";
  horizon: number;
  names: string[];
  params: number[];
  bse: number[];
  llf: number;
  aic: number;
  bic: number;
  volatility: number[];
  forecast: number[];
  tightParams: number[];
  tightLlf: number;
}

const isCase = (value: unknown): value is GarchCase =>
  isObject(value) && Array.isArray(Reflect.get(value, "returns")) && Array.isArray(Reflect.get(value, "tightParams"));
const cases = referenceCases("garch-reference.json", isCase);

/** The formula's answer over returns in column A of sheet R, errors as their codes, blank rows dropped. */
function answer(formula: string, returns: readonly StoredCellValue[]): CellValue[][] {
  const sheets = [
    { name: "R", data: returns.map((value) => [{ v: value }]) },
    { name: "F", data: [[{ v: formula }]] },
  ];
  const grid = new SpreadsheetEngine().calculateWorkbook(sheets).at(-1)?.data ?? [];
  return grid.map((row) => row.map((cell) => (isSpreadsheetErrorValue(cell) ? cell.code : cell))).filter((row) => row.some((cell) => cell !== ""));
}

const within = (actual: CellValue | undefined, expected: number, share: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= share * Math.max(1, Math.abs(expected));
const allWithin = (actual: readonly (CellValue | undefined)[], expected: readonly number[], share: number): boolean =>
  actual.length === expected.length && expected.every((value, i) => within(actual[i], value, share));
const rangeOf = (count: number): string => `R!A1:A${count}`;
const specOf = (reference: GarchCase): GarchSpec => ({ p: reference.p, q: reference.q, distribution: reference.dist });
const labelOf = (reference: GarchCase): string => `GARCH(${reference.p}, ${reference.q}) ${reference.dist}, ${reference.returns.length} points`;
const formulaOf = (reference: GarchCase, part: string): string =>
  `=GARCH(${rangeOf(reference.returns.length)}, ${reference.p}, ${reference.q}, "${reference.dist}", ${reference.horizon}, "${part}")`;
const labelled = (table: CellValue[][], label: string): CellValue | undefined => table.find((row) => row[0] === label)?.[1];

describe("GARCH at arch's own parameters", () => {
  cases.forEach((reference) => {
    const spec = specOf(reference);
    const data = garchData(reference.returns);

    it(`${labelOf(reference)}: the conditional volatility, log-likelihood and forecasts`, () => {
      assert.ok(allWithin(garchVariances(spec, data, reference.params).map(Math.sqrt), reference.volatility, ROUNDING));
      assert.ok(within(garchLogLikelihood(spec, data, reference.params), reference.llf, ROUNDING));
      assert.ok(allWithin(garchForecasts(spec, data, reference.params, reference.horizon), reference.forecast, ROUNDING));
    });

    it(`${labelOf(reference)}: the robust standard errors`, () => {
      const covariance = garchCovariance(spec, data, reference.params);
      assert.ok(covariance);
      assert.ok(
        reference.bse.every((error, i) => Math.abs(Math.sqrt(covariance[i]?.[i] ?? 0) - error) <= DIFFERENCES * error),
        labelOf(reference),
      );
    });
  });
});

describe("GARCH's fit against arch", () => {
  cases.forEach((reference) => {
    const label = labelOf(reference);

    it(`${label}: the summary reaches arch's optimum`, () => {
      const table = answer(formulaOf(reference, "summary"), reference.returns);
      const count = reference.names.length;
      assert.deepEqual(table[0], ["", "coef", "std err", "t", "P>|t|", "[0.025", "0.975]"]);
      assert.deepEqual(
        table.slice(1, count + 1).map((row) => row[0]),
        reference.names,
      );
      const logLikelihood = labelled(table, "Log-Likelihood");
      assert.ok(typeof logLikelihood === "number" && Math.abs(logLikelihood - reference.tightLlf) <= OPTIMUM, `${label}: ${String(logLikelihood)}`);
      assert.ok(within(labelled(table, "AIC"), -2 * logLikelihood + 2 * count, ROUNDING));
      assert.ok(within(labelled(table, "BIC"), -2 * logLikelihood + count * Math.log(reference.returns.length), ROUNDING));
      assert.ok(Math.abs(reference.aic - (-2 * reference.llf + 2 * count)) <= ROUNDING * Math.abs(reference.aic));
      assert.equal(labelled(table, "No. Observations"), reference.returns.length);
      assert.ok(
        allWithin(
          table.slice(1, count + 1).map((row) => row[1]),
          reference.tightParams,
          SEARCH,
        ),
        label,
      );
    });

    it(`${label}: the volatility and forecasts at the fit`, () => {
      const volatility = answer(formulaOf(reference, "volatility"), reference.returns).map((row) => row[0]);
      assert.ok(allWithin(volatility, reference.volatility, SEARCH), label);
      const forecast = answer(formulaOf(reference, "forecast"), reference.returns);
      assert.deepEqual(forecast[0], ["horizon", "variance"]);
      assert.deepEqual(
        forecast.slice(1).map((row) => row[0]),
        reference.forecast.map((_, step) => step + 1),
      );
      assert.ok(
        allWithin(
          forecast.slice(1).map((row) => row[1]),
          reference.forecast,
          SEARCH,
        ),
        label,
      );
    });
  });
});

/** A GARCH(1,1) path with normal shocks from a seeded generator. */
function garchPath(random: Random, points: number, omega: number, alpha: number, beta: number): number[] {
  const normal = (): number => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const state = { variance: omega / (1 - alpha - beta) };
  return Array.from({ length: points }, () => {
    const shock = Math.sqrt(state.variance) * normal();
    state.variance = omega + alpha * shock * shock + beta * state.variance;
    return shock;
  });
}

const firstReturns = cases[0]?.returns ?? [];
const someReturns = firstReturns.slice(0, 40);

describe("GARCH's argument rules", () => {
  const rules: [string, StoredCellValue[], string, string][] = [
    ["a blank point", [...someReturns.slice(0, 10), "", ...someReturns.slice(11)], "#VALUE!", ""],
    ["a text point", [...someReturns.slice(0, 10), "x", ...someReturns.slice(11)], "#VALUE!", ""],
    ["19 points", someReturns.slice(0, 19), "#NUM!", ""],
    ["10001 points", Array.from({ length: 10_001 }, (_, t) => someReturns[t % someReturns.length] ?? 0), "#NUM!", ""],
    ["p 0", someReturns, "#NUM!", ", 0"],
    ["p 1.5", someReturns, "#NUM!", ", 1.5"],
    ["p 11", someReturns, "#NUM!", ", 11"],
    ["q -1", someReturns, "#NUM!", ", 1, -1"],
    ["q 11", someReturns, "#NUM!", ", 1, 11"],
    ["an unknown dist", someReturns, "#VALUE!", ', 1, 1, "skewt"'],
    ["horizon 0", someReturns, "#NUM!", ', 1, 1, "normal", 0'],
    ["horizon 10001", someReturns, "#NUM!", ', 1, 1, "normal", 10001'],
    ["an unknown part", someReturns, "#VALUE!", ', 1, 1, "normal", 1, "residuals"'],
    ["more parameters than points", someReturns.slice(0, 20), "#NUM!", ', 10, 10, "t"'],
  ];
  rules.forEach(([label, returns, code, rest]) => {
    it(`${label} is ${code}`, () => {
      assert.deepEqual(answer(`=GARCH(${rangeOf(returns.length)}${rest})`, returns), [[code]]);
    });
  });

  it("an error cell inside the returns is that error", () => {
    const returns = someReturns.map((value, t): StoredCellValue => (t === 5 ? "=1/0" : value));
    assert.deepEqual(answer(`=GARCH(${rangeOf(returns.length)})`, returns), [["#DIV/0!"]]);
  });

  it("a constant series is #NUM!, not a hang", () => {
    assert.deepEqual(
      answer(
        `=GARCH(${rangeOf(30)})`,
        Array.from({ length: 30 }, () => 1),
      ),
      [["#NUM!"]],
    );
  });

  it("returns in a row give the volatility along the row", () => {
    const reference = cases[0];
    assert.ok(reference);
    const columnAnswer = answer(formulaOf(reference, "volatility"), reference.returns).map((row) => row[0]);
    const sheets = [
      { name: "R", data: [reference.returns.map((value) => ({ v: value }))] },
      { name: "F", data: [[{ v: `=GARCH(R!A1:${indexToColumn(reference.returns.length - 1)}1, 1, 1, "${reference.dist}", 1, "volatility")` }]] },
    ];
    const rowAnswer = new SpreadsheetEngine().calculateWorkbook(sheets).at(-1)?.data[0] ?? [];
    assert.deepEqual(rowAnswer.slice(0, reference.returns.length), columnAnswer);
  });
});

const summaryOf = (values: readonly number[]): CellValue[][] => answer(`=GARCH(${rangeOf(values.length)})`, values);

describe("GARCH's generated properties", () => {
  it(`the free reals and arch's parameters map onto each other (seed ${SEED})`, () => {
    forTrials(SEED, TRIALS * 5, (random) => {
      const spec: GarchSpec = { p: 1 + Math.floor(random() * 3), q: Math.floor(random() * 3), distribution: random() < 0.5 ? "normal" : "t" };
      const free = Array.from({ length: 2 + spec.p + spec.q + (spec.distribution === "t" ? 1 : 0) }, () => (random() - 0.5) * 6);
      const params = constrained(spec, free);
      const persistence = params.slice(2, 2 + spec.p + spec.q).reduce((sum, value) => sum + value, 0);
      assert.ok((params[1] ?? 0) > 0 && persistence < 1 && params.slice(2, 2 + spec.p + spec.q).every((value) => value > 0));
      unconstrained(spec, params).forEach((value, i) => assert.ok(Math.abs(value - (free[i] ?? 0)) <= 1e-9 * Math.max(1, Math.abs(value))));
    });
  });

  it(`the summary's parameters reproduce the volatility, and the forecasts decay to the long-run variance (seed ${SEED + 1})`, () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const returns = garchPath(random, 300, 0.05 + random() * 0.2, 0.05 + random() * 0.1, 0.6 + random() * 0.25);
      const summary = answer(`=GARCH(${rangeOf(returns.length)})`, returns);
      const [mu, omega, alpha, beta] = summary.slice(1, 5).map((row) => Number(row[1]));
      const variances = answer(`=GARCH(${rangeOf(returns.length)}, 1, 1, "normal", 1, "volatility")`, returns).map((row) => Number(row[0]) ** 2);
      variances.slice(1).forEach((variance, t) => {
        const expected = (omega ?? 0) + (alpha ?? 0) * ((returns[t] ?? 0) - (mu ?? 0)) ** 2 + (beta ?? 0) * (variances[t] ?? 0);
        assert.ok(Math.abs(variance - expected) <= ROUNDING * expected);
      });
      const longRun = (omega ?? 0) / (1 - (alpha ?? 0) - (beta ?? 0));
      const forecasts = answer(`=GARCH(${rangeOf(returns.length)}, 1, 1, "normal", 8, "forecast")`, returns)
        .slice(1)
        .map((row) => Number(row[1]));
      forecasts.slice(1).forEach((forecast, h) => {
        const expected = longRun + ((alpha ?? 0) + (beta ?? 0)) * ((forecasts[h] ?? 0) - longRun);
        assert.ok(Math.abs(forecast - expected) <= ROUNDING * Math.max(1, Math.abs(expected)));
      });
    });
  });

  it(`shifting the returns shifts mu and leaves the likelihood (seed ${SEED + 2})`, () => {
    forTrials(SEED + 2, TRIALS, (random) => {
      const returns = garchPath(random, 250, 0.1, 0.1, 0.8);
      const shift = (random() - 0.5) * 20;
      const [plain, moved] = [summaryOf(returns), summaryOf(returns.map((value) => value + shift))];
      assert.ok(within(labelled(moved, "Log-Likelihood"), Number(labelled(plain, "Log-Likelihood")), OPTIMUM));
      assert.ok(within(moved[1]?.[1], Number(plain[1]?.[1]) + shift, SEARCH));
    });
  });
});
