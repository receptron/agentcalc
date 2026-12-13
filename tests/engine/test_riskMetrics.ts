// MAXDRAWDOWN, CAGR, VOLATILITY, SHARPE, SORTINO, VAR.HIST, VAR.PARAM, CVAR and CAPM.BETA against their
// pandas / numpy / scipy definitions over the series tests/tools/generate_risk_metrics_reference.py drew
// (to 1e-12, as the issue pins them), their argument rules both ways, and properties over generated
// series, which print their seed; rerun them with RISK_METRICS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose } from "./closeness.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import {
  conditionalVar,
  historicalVar,
  marketBeta,
  maxDrawdown,
  parametricVar,
  sharpeRatio,
  sortinoRatio,
} from "../../src/engine/functions/risk-metrics-math.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const SEED = Number(process.env["RISK_METRICS_SEED"] ?? 20261213);
const TRIALS = 40;
const TOLERANCE = 1e-12;
// A property compares two computations of the same quantity, each rounded its own way.
const PROPERTY_TOLERANCE = 1e-10;

interface RiskCase {
  function: string;
  series: number[];
  benchmark?: number[];
  args: (number | string)[];
  expected: number | string;
}

const isRiskCase = (value: unknown): value is RiskCase => isObject(value) && typeof Reflect.get(value, "function") === "string";
const cases = referenceCases("risk-metrics-reference.json", isRiskCase);

const argumentText = (value: number | string): string => (typeof value === "number" ? String(value) : `"${value}"`);

/** What `name` answers over `series` in column A (and `benchmark` in column B), with `args` after them. */
function answerOf(
  name: string,
  series: readonly StoredCellValue[],
  args: readonly (number | string)[] = [],
  benchmark?: readonly StoredCellValue[],
): CellValue {
  const ranges = benchmark === undefined ? `A1:A${series.length}` : `A1:A${series.length},B1:B${benchmark.length}`;
  const rest = args.map((arg) => `,${argumentText(arg)}`).join("");
  const length = Math.max(series.length, benchmark?.length ?? 0);
  const rows = Array.from({ length }, (_, at) => [series[at] ?? "", benchmark?.[at] ?? ""]);
  return spilledBeside(`=${name}(${ranges}${rest})`, rows)[0]?.[0] ?? "";
}

describe("against the pandas / numpy / scipy definitions", () => {
  it("answers every case of the fixture to 1e-12", () => {
    cases.forEach((each, index) => {
      const answer = answerOf(each.function, each.series, each.args, each.benchmark);
      const label = `case ${index} ${each.function}(${each.args.join(", ")}) over ${each.series.length}`;
      if (typeof each.expected === "string") assert.equal(String(answer), each.expected, label);
      else assertRelativelyClose(answer, each.expected, label, TOLERANCE);
    });
  });
});

const PRICES = [100, 120, 90, 130, 80, 110];
const RETURNS = [0.01, -0.02, 0.015, -0.005, 0.03, -0.01];

describe("argument rules", () => {
  it("reads prices: a price at or below 0 is #NUM!, one price is no drawdown and no growth rate", () => {
    assertRelativelyClose(answerOf("MAXDRAWDOWN", PRICES), 80 / 130 - 1, "drawdown");
    assert.equal(answerOf("MAXDRAWDOWN", [100]), 0);
    assert.equal(answerOf("MAXDRAWDOWN", [100, 0, 50]), "#NUM!");
    assert.equal(answerOf("CAGR", [100, -5, 50]), "#NUM!");
    assert.equal(answerOf("CAGR", [100]), "#DIV/0!");
    assertRelativelyClose(answerOf("CAGR", [100, 110, 121]), 0.1, "two periods of 10%");
    assertRelativelyClose(answerOf("CAGR", [100, 110, 121], [2]), 0.21, "two periods a year");
    assert.equal(answerOf("CAGR", [100, 121], [0]), "#NUM!");
  });

  it("refuses a blank, text or error in a series, as the time series functions do", () => {
    assert.equal(String(answerOf("SHARPE", [0.01, "", 0.02])), "#VALUE!");
    assert.equal(String(answerOf("VOLATILITY", [0.01, "x", 0.02])), "#VALUE!");
    assert.equal(String(answerOf("VAR.HIST", [0.01, "=1/0", 0.02])), "#DIV/0!");
    assert.equal(String(answerOf("SHARPE", RETURNS, ["x"])), "#VALUE!");
  });

  it("needs a spread: one return or no variation is #DIV/0!", () => {
    assert.equal(answerOf("VOLATILITY", [0.01]), "#DIV/0!");
    assert.equal(answerOf("VOLATILITY", [0.01, 0.01, 0.01]), 0);
    assert.equal(answerOf("SHARPE", [0.01, 0.01, 0.01]), "#DIV/0!");
    assert.equal(answerOf("SHARPE", [0.01]), "#DIV/0!");
    assert.equal(answerOf("SORTINO", [0.01, 0.02, 0.03]), "#DIV/0!");
    assert.equal(answerOf("VAR.PARAM", [0.01, 0.01]), "#DIV/0!");
    assert.equal(answerOf("CVAR", [0.01, 0.01], [0.95, "parametric"]), "#DIV/0!");
    assert.equal(answerOf("CAPM.BETA", RETURNS, [], [0.01, 0.01, 0.01, 0.01, 0.01, 0.01]), "#DIV/0!");
  });

  it("takes confidence strictly between 0 and 1 and periods_per_year above 0", () => {
    [0, 1, 1.5, -0.2].forEach((confidence) => {
      assert.equal(answerOf("VAR.HIST", RETURNS, [confidence]), "#NUM!", `VAR.HIST ${confidence}`);
      assert.equal(answerOf("VAR.PARAM", RETURNS, [confidence]), "#NUM!", `VAR.PARAM ${confidence}`);
      assert.equal(answerOf("CVAR", RETURNS, [confidence]), "#NUM!", `CVAR ${confidence}`);
    });
    [0, -12].forEach((periods) => {
      assert.equal(answerOf("VOLATILITY", RETURNS, [periods]), "#NUM!");
      assert.equal(answerOf("SHARPE", RETURNS, [0, periods]), "#NUM!");
      assert.equal(answerOf("SORTINO", RETURNS, [0, periods]), "#NUM!");
    });
  });
});

describe("argument rules", () => {
  it("refuses an option out of range before a series without spread", () => {
    assert.equal(answerOf("SHARPE", [1, 1], [0, 0]), "#NUM!");
    assert.equal(answerOf("SORTINO", [1, 2], [0, 0]), "#NUM!");
    assert.equal(answerOf("VOLATILITY", [0.1], [0]), "#NUM!");
    assert.equal(answerOf("VAR.PARAM", [0.1, 0.1], [1.5]), "#NUM!");
    assert.equal(answerOf("CVAR", [0.1, 0.1], [0, "parametric"]), "#NUM!");
    assert.equal(answerOf("SHARPE", [1, 1]), "#DIV/0!");
    assert.equal(answerOf("SORTINO", [1, 2]), "#DIV/0!");
  });

  it("reads CVAR's method in any case, and refuses another", () => {
    assert.equal(answerOf("CVAR", RETURNS, [0.9, "PARAMETRIC"]), answerOf("CVAR", RETURNS, [0.9, "parametric"]));
    assert.equal(
      spilledBeside(
        "=CVAR(A1:A6,0.9,)",
        RETURNS.map((value) => [value]),
      )[0]?.[0],
      answerOf("CVAR", RETURNS, [0.9]),
    );
    assert.equal(String(answerOf("CVAR", RETURNS, [0.9, "gaussian"])), "#VALUE!");
  });

  it("states the defaults: confidence 0.95, no annualising, risk-free rate and target 0", () => {
    assert.equal(answerOf("VAR.HIST", RETURNS), answerOf("VAR.HIST", RETURNS, [0.95]));
    assert.equal(answerOf("SHARPE", RETURNS), answerOf("SHARPE", RETURNS, [0, 1]));
    assert.equal(answerOf("SORTINO", RETURNS), answerOf("SORTINO", RETURNS, [0, 1]));
    assert.equal(answerOf("CVAR", RETURNS), answerOf("CVAR", RETURNS, [0.95, "historical"]));
  });

  it("pairs CAPM.BETA's series by position: different lengths are #N/A, the benchmark against itself 1", () => {
    assert.equal(answerOf("CAPM.BETA", RETURNS, [], RETURNS.slice(1)), "#N/A");
    assertRelativelyClose(answerOf("CAPM.BETA", RETURNS, [], RETURNS), 1, "itself");
    assert.equal(marketBeta([0.01], [0.02]), DIV_ZERO_ERROR);
  });

  it("answers VAR.HIST of one return with that return, and its CVAR with it too", () => {
    assert.equal(answerOf("VAR.HIST", [-0.04]), -0.04);
    assert.equal(answerOf("CVAR", [-0.04]), -0.04);
  });

  it("reads a series laid out in a row", () => {
    const rowFormula = `=SHARPE(A1:F1,0,12)`;
    const row = spilledBeside(rowFormula, [RETURNS])[0]?.[0];
    assertRelativelyClose(row, Number(answerOf("SHARPE", RETURNS, [0, 12])), "row");
  });
});

const series = (random: Random, length: number): number[] => Array.from({ length }, () => Math.round((random() - 0.48) * 6e4) / 1e6);
const pricesFrom = (returns: readonly number[]): number[] => {
  const path = [1];
  returns.forEach((value) => path.push((path.at(-1) ?? 1) * (1 + value)));
  return path;
};
const lengthOf = (random: Random): number => 3 + Math.floor(random() * 60);
const near = (actual: number | unknown, expected: number, label: string): void => assertRelativelyClose(actual, expected, label, PROPERTY_TOLERANCE);

describe(`properties over generated series (RISK_METRICS_SEED=${SEED})`, () => {
  it("a ratio does not change when the returns are scaled, nor a drawdown when the prices are", () => {
    forTrials(SEED, TRIALS, (random) => {
      const returns = series(random, lengthOf(random));
      const scale = 0.5 + random() * 4;
      const scaled = returns.map((value) => value * scale);
      const sharpe = sharpeRatio(returns, 0, 1);
      if (typeof sharpe === "number") near(sharpeRatio(scaled, 0, 1), sharpe, "Sharpe");
      const sortino = sortinoRatio(returns, 0, 1);
      if (typeof sortino === "number") near(sortinoRatio(scaled, 0, 1), sortino, "Sortino");
      const prices = pricesFrom(returns);
      const drawdown = maxDrawdown(prices);
      assert.ok(typeof drawdown === "number" && drawdown <= 0 && drawdown > -1, `drawdown ${String(drawdown)}`);
      near(maxDrawdown(prices.map((price) => price * scale)), drawdown, "drawdown scaled");
    });
  });

  it("the expected shortfall lies at or below its value at risk, and VaR falls as confidence rises", () => {
    forTrials(SEED, TRIALS, (random) => {
      const returns = series(random, lengthOf(random));
      const confidence = 0.5 + random() * 0.49;
      const historical = historicalVar(returns, confidence);
      const shortfall = conditionalVar(returns, confidence, "historical");
      assert.ok(Number(shortfall) <= Number(historical), `historical ${String(shortfall)} ≤ ${String(historical)}`);
      const parametric = parametricVar(returns, confidence);
      assert.ok(Number(conditionalVar(returns, confidence, "parametric")) <= Number(parametric), "parametric");
      assert.ok(Number(historicalVar(returns, confidence + 0.005)) <= Number(historical), "monotone");
    });
  });

  it("annualising multiplies by √periods, and a portfolio built from the benchmark has that slope as beta", () => {
    forTrials(SEED, TRIALS, (random) => {
      const benchmark = series(random, lengthOf(random));
      const slope = random() * 3 - 1;
      const portfolio = benchmark.map((value) => 0.001 + slope * value);
      near(marketBeta(portfolio, benchmark), slope, "beta");
      const yearly = answerOf("VOLATILITY", benchmark, [252]);
      near(yearly, Number(answerOf("VOLATILITY", benchmark)) * Math.sqrt(252), "volatility");
    });
  });
});
