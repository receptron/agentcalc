import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  budgetedSearch,
  differencesNeeded,
  isConstant,
  MAX_D,
  nearUnitRoot,
  neighbours,
  searchBounds,
  seasonalDifferencesNeeded,
  seasonalStrength,
  startModels,
  stepwiseSearch,
  type AutoOrders,
} from "../../src/engine/functions/arima-auto-math.ts";
import { arimaAutoOf, type AutoOptions } from "../../src/engine/functions/arima-auto.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { arimaCriteria } from "../../src/engine/functions/arima-table-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const orders = (p: number, q: number, seasonalP: number, seasonalQ: number, constant: boolean): AutoOrders => ({ p, q, seasonalP, seasonalQ, constant });
const key = ({ p, q, seasonalP, seasonalQ, constant }: AutoOrders): string => `${p}${q}${seasonalP}${seasonalQ}${constant ? "c" : ""}`;
const distance = (target: AutoOrders) => (candidate: AutoOrders) =>
  Math.abs(candidate.p - target.p) +
  Math.abs(candidate.q - target.q) +
  Math.abs(candidate.seasonalP - target.seasonalP) +
  Math.abs(candidate.seasonalQ - target.seasonalQ) +
  (candidate.constant === target.constant ? 0 : 1);

// auto.arima's nmodels, written out so that a changed budget fails here.
const BUDGET = 94;
const yearly = searchBounds(100, 12, true);
const plain = searchBounds(100, 1, false);

describe("ARIMA.AUTO's bounds", () => {
  it("caps the orders at a third of the points (of the seasons), and p, q below the period with a season", () => {
    assert.deepEqual(yearly, { maxP: 5, maxQ: 5, maxSeasonalP: 2, maxSeasonalQ: 2, constantAllowed: true, points: 100 });
    assert.deepEqual(searchBounds(30, 2, true), { maxP: 1, maxQ: 1, maxSeasonalP: 2, maxSeasonalQ: 2, constantAllowed: true, points: 30 });
    assert.deepEqual(searchBounds(6, 1, true), { maxP: 2, maxQ: 2, maxSeasonalP: 0, maxSeasonalQ: 0, constantAllowed: true, points: 6 });
    assert.deepEqual(searchBounds(20, 12, true), { maxP: 5, maxQ: 5, maxSeasonalP: 0, maxSeasonalQ: 0, constantAllowed: true, points: 20 });
  });
});

describe("ARIMA.AUTO's stepwise search", () => {
  it("starts from auto.arima's models, the constant-free null model last", () => {
    assert.deepEqual(startModels(yearly).map(key), ["2211c", "0000c", "1010c", "0101c", "0000"]);
    assert.deepEqual(startModels(plain).map(key), ["2200", "0000", "1000", "0100"]);
  });

  it("starts a short series from (1,1)(0,0), and clamps the starts to the bounds", () => {
    assert.deepEqual(startModels(searchBounds(8, 1, true)).map(key), ["1100c", "0000c", "1000c", "0100c", "0000"]);
    assert.deepEqual(startModels(searchBounds(30, 2, true)).map(key), ["1111c", "0000c", "1010c", "0101c", "0000"]);
    assert.deepEqual(startModels(searchBounds(2, 1, true)).map(key), ["0000c", "0000c", "0000"]);
  });

  it("steps the seasonal orders, then the plain ones, then the constant, within the bounds", () => {
    assert.deepEqual(neighbours(orders(0, 0, 0, 0, true), searchBounds(100, 1, true)).map(key), ["1000c", "0100c", "1100c", "0000"]);
    assert.deepEqual(neighbours(orders(5, 5, 2, 2, false), searchBounds(100, 12, false)).map(key), ["5512", "5521", "5511", "4522", "5422", "4422"]);
  });

  it("walks to the least criterion, fitting each model once", () => {
    const target = orders(4, 1, 2, 0, false);
    const { visits, best } = stepwiseSearch(yearly, distance(target));
    assert.equal(best && key(best.orders), key(target));
    assert.equal(new Set(visits.map((visit) => key(visit.orders))).size, visits.length);
  });
});

describe("ARIMA.AUTO's search budgets", () => {
  it("keeps the earlier model on a tie", () => {
    const { visits, best } = stepwiseSearch(yearly, () => 1);
    assert.equal(best, visits[0]);
  });

  it("stops at the model budget", () => {
    const calls = { count: 0 };
    const { visits } = stepwiseSearch(yearly, () => -(calls.count += 1));
    assert.equal(visits.length, BUDGET);
    assert.equal(calls.count, BUDGET);
  });

  it("stops before the next fit once the work allowed is spent", () => {
    const calls = { count: 0 };
    const { visits, stopped } = stepwiseSearch(
      yearly,
      () => -(calls.count += 1),
      () => calls.count >= 3,
    );
    assert.equal(stopped, true);
    assert.equal(visits.length, 3);
  });

  it("fits nothing more once the work budget is spent, and stops a search whose last fit spends it", () => {
    const starts = startModels(yearly).length;
    const unit = 10;
    const run = (budget: number) => {
      const calls = { count: 0 };
      const measure = () => {
        calls.count += 1;
        return { criterion: null, work: unit };
      };
      const search = budgetedSearch(yearly, measure, budget);
      return { calls: calls.count, stopped: search.stopped };
    };
    assert.deepEqual(run(unit * starts), { calls: starts, stopped: false });
    assert.deepEqual(run(unit * starts - 1), { calls: starts, stopped: true });
    assert.deepEqual(run(unit * 2 + 1), { calls: 3, stopped: true });
  });

  it("screens out an AR or MA root within 1.01 of the unit circle, as myarima", () => {
    assert.equal(nearUnitRoot([0.5], [0.4]), false);
    assert.equal(nearUnitRoot([1 / 1.005], []), true);
    assert.equal(nearUnitRoot([], [-1 / 1.005]), true);
    assert.equal(nearUnitRoot([1 / 1.02], [-1 / 1.02]), false);
    assert.equal(nearUnitRoot([0, 0, 0, 1 / 1.005 ** 4], []), true);
    assert.equal(nearUnitRoot([1e-9], [0, 1e-9]), false);
  });

  it("has no best when no fit succeeds, and tries no neighbour", () => {
    const bounds = searchBounds(100, 1, true);
    const { visits, best } = stepwiseSearch(bounds, () => null);
    assert.equal(best, undefined);
    assert.equal(visits.length, startModels(bounds).length);
  });
});

describe("ARIMA.AUTO's differencing", () => {
  const ramp = Array.from({ length: 30 }, (_, at) => at * at);

  it("differences while KPSS rejects, at most twice", () => {
    assert.equal(
      differencesNeeded(ramp, () => 0.01),
      MAX_D,
    );
    assert.equal(
      differencesNeeded(ramp, () => 0.5),
      0,
    );
  });

  it("rejects below the 5% level only, and differences at most twice", () => {
    assert.equal(
      differencesNeeded(ramp, () => 0.0499),
      2,
    );
    assert.equal(
      differencesNeeded(ramp, () => 0.05),
      0,
    );
    const cubic = Array.from({ length: 30 }, (_, at) => at ** 3);
    assert.equal(
      differencesNeeded(cubic, () => 0.01),
      2,
    );
  });

  it("treats a series within R's all.equal tolerance of constant as constant", () => {
    assert.ok(isConstant([0.1, 0.1 + 1e-12, 0.1]));
    assert.ok(!isConstant([0.1, 0.1 + 1e-6, 0.1]));
    assert.ok(isConstant([0, 0, 0]));
    assert.ok(!isConstant([0, 1e-6, 0]));
    assert.ok(!isConstant([1, 1, 1, 1, 1.00000005]));
    assert.ok(!isConstant([1e308, 9e307, 9e307]));
    assert.ok(!isConstant([1e308, Number.MAX_VALUE, Number.MAX_VALUE, Number.MAX_VALUE]));
    assert.ok(!isConstant([-Number.MAX_VALUE, Number.MAX_VALUE]));
    assert.ok(isConstant([Number.MAX_VALUE, Number.MAX_VALUE * (1 - 1e-12), Number.MAX_VALUE]));
    assert.ok(isConstant([1e-300, 2e-300]));
  });

  it("stops at a constant series, and steps back where the test cannot be taken", () => {
    assert.equal(
      differencesNeeded([3, 3, 3, 3], () => 0.01),
      0,
    );
    assert.equal(
      differencesNeeded([1, 2, 3, 4, 5, 6], () => 0.01),
      1,
    );
    const pvalues = [0.01, null];
    assert.equal(
      differencesNeeded(ramp, () => pvalues.shift() ?? null),
      0,
    );
    assert.equal(
      differencesNeeded(ramp, () => null),
      0,
    );
  });
});

describe("ARIMA.AUTO's seasonal differencing", () => {
  it("takes a seasonal difference only past a strength of 0.64, over more than two periods of a varying series", () => {
    const nine = [1, 4, 2, 3, 1, 4, 2, 3, 1];
    assert.equal(
      seasonalDifferencesNeeded(nine, 4, () => 0.6401),
      1,
    );
    assert.equal(
      seasonalDifferencesNeeded(nine, 4, () => 0.64),
      0,
    );
    assert.equal(
      seasonalDifferencesNeeded(nine.slice(0, 8), 4, () => 1),
      0,
    );
    assert.equal(
      seasonalDifferencesNeeded([5, 5, 5, 5, 5, 5, 5, 5, 5, 5], 4, () => 1),
      0,
    );
    assert.equal(
      seasonalDifferencesNeeded(nine, 1, () => 1),
      0,
    );
  });

  it("measures the seasonal strength in [0, 1]", () => {
    assert.equal(seasonalStrength([1, -1, 1, -1], [0, 0, 0, 0]), 1);
    assert.equal(seasonalStrength([0, 0, 0], [0, 0, 0]), 0);
    assert.equal(seasonalStrength([0, 0, 0, 0], [1, -1, 1, -1]), 0);
  });
});

const series = Array.from({ length: 40 }, (_, at) => 10 + Math.sin(at) + 0.1 * at);
const column = (values: readonly (number | string)[]) => values.map((value) => [value]);
const answer = (args: string, values: readonly (number | string)[] = series) => spilledBeside(`=ARIMA.AUTO(A1:A${values.length}${args})`, column(values));
const CRITERION_COLUMN: Readonly<Record<string, number>> = { '"aic"': 2, "": 3, '"aicc"': 3, '"bic"': 4 };
const chosenLabel = (criterion: string, values: readonly number[]) => answer(`,,,${criterion},"summary"`, values)[0]?.[1];
const lowestOfSearch = (criterion: string, values: readonly number[]) => {
  const column = CRITERION_COLUMN[criterion] ?? 0;
  const rows = answer(`,,,${criterion},"models"`, values).slice(1);
  const scores = rows.map((row) => (typeof row[column] === "number" ? row[column] : Number.POSITIVE_INFINITY));
  return rows[scores.indexOf(Math.min(...scores))]?.[0];
};

describe("ARIMA.AUTO's arguments and parts", () => {
  it("refuses a missing point, a bad period, horizon, criterion or part", () => {
    assert.deepEqual(answer("", [...series.slice(0, 10), "x", ...series.slice(11)]), [["#VALUE!"]]);
    assert.deepEqual(answer("", [...series.slice(0, 10), "", ...series.slice(11)]), [["#VALUE!"]]);
    assert.deepEqual(answer("", [...series.slice(0, 10), "=NA()", ...series.slice(11)]), [["#VALUE!"]]);
    assert.deepEqual(answer(",,0"), [["#NUM!"]]);
    assert.deepEqual(answer(",1.5"), [["#NUM!"]]);
    assert.deepEqual(answer(",0"), [["#NUM!"]]);
    assert.deepEqual(answer(',,,"hqic"'), [["#VALUE!"]]);
    assert.deepEqual(answer(',,,,"fit"'), [["#VALUE!"]]);
  });

  it("labels as forecast does: a zero mean where undifferenced without a constant", () => {
    const split = [10.17, 8.98, 10.49, 11.59, 10.59, 9.44, 9.28, 10.24, 10.17, 9.19, 9.68, 11.6];
    assert.ok(answer(',,,,"models"', split).some((row) => row[0] === "ARIMA(0,0,0) with zero mean"));
  });

  it("labels the chosen model in its summary and lists every model tried", () => {
    const summary = answer(',,,,"summary"');
    assert.equal(summary[0]?.[0], "model");
    assert.match(String(summary[0]?.[1]), /^ARIMA\(\d,\d,\d\)/);
    const models = answer(',,,"bic","models"');
    assert.deepEqual(models[0], ["model", "Log Likelihood", "AIC", "AICc", "BIC"]);
    assert.ok(models.slice(1).some((row) => row[0] === summary[0]?.[1]));
  });

  it("refuses a series constant once differenced, where auto.arima fits a fixed deterministic model", () => {
    const ramp = Array.from({ length: 12 }, (_, at) => at + 1);
    const decimalRamp = Array.from({ length: 12 }, (_, at) => (at + 1) / 10);
    assert.notDeepEqual(answer(',,,,"models"', [1, 1, 1, 1, 1.00000005]), [["#DIV/0!"]]);
    [ramp, decimalRamp].forEach((values) => ["", ',,,,"summary"', ',,,,"models"'].forEach((args) => assert.deepEqual(answer(args, values), [["#DIV/0!"]])));
    assert.deepEqual(answer("", [4, 4, 4, 4, 4, 4]), [["#DIV/0!"]]);
    assert.deepEqual(answer("", [1]), [["#DIV/0!"]]);
  });

  it("ranks three points by AIC whatever is asked, so a model with no AICc can win", () => {
    const models = answer(',,,"aicc","models"', [1, 3, 2]);
    const summary = answer(',,,"aicc","summary"', [1, 3, 2]);
    const chosen = models.find((row) => row[0] === summary[0]?.[1]);
    assert.equal(chosen?.[3], "#NUM!");
    const aics = models.slice(1).map((row) => (typeof row[2] === "number" ? row[2] : Number.POSITIVE_INFINITY));
    assert.equal(chosen?.[2], Math.min(...aics));
  });

  it("chooses the first lowest of the criterion asked for, AICc when it is left out", () => {
    const split = [10.17, 8.98, 10.49, 11.59, 10.59, 9.44, 9.28, 10.24, 10.17, 9.19, 9.68, 11.6];
    ["", '"aic"'].forEach((criterion) => assert.equal(chosenLabel(criterion, split), lowestOfSearch(criterion, split)));
    assert.notEqual(chosenLabel('"aic"', split), chosenLabel("", split));
    const shortSeries = [1, 0, 0.3, 0, 0];
    ['"bic"', '"aicc"'].forEach((criterion) => assert.equal(chosenLabel(criterion, shortSeries), lowestOfSearch(criterion, shortSeries)));
    assert.notEqual(chosenLabel('"bic"', shortSeries), chosenLabel('"aicc"', shortSeries));
  });
});

describe("ARIMA.AUTO's differencing through the formula", () => {
  it("measures the seasonal strength with mstl's window, so this series takes no seasonal difference (a window of 7 would take one)", () => {
    const models = answer(',2,,,"models"', [-4, 4, 5, 5, 4, -3, -1, -4, 1, -2, -5, 1]);
    assert.match(String(models[1]?.[0]), /\(\d,0,\d\)\[2\]/);
  });

  it("measures the seasonal strength of huge values as of small ones", () => {
    const flip = Array.from({ length: 12 }, (_, at) => (at % 2 === 0 ? 1 : -1));
    [1, 1e175].forEach((size) => {
      assert.deepEqual(
        answer(
          ',2,,,"models"',
          flip.map((value) => value * size),
        ),
        [["#DIV/0!"]],
      );
      const windowed = [-4, 4, 5, 5, 4, -3, -1, -4, 1, -2, -5, 1].map((value) => value * size);
      assert.match(String(answer(',2,,,"models"', windowed)[1]?.[0]), /\(\d,0,\d\)\[2\]/);
    });
  });

  it("measures the seasonal strength with stl's two inner passes, so this series takes a seasonal difference", () => {
    const models = answer(',2,,,"models"', [4, 3, 3, -1, -4, 2, -3, 3, -1, 0, -5, -5]);
    assert.match(String(models[1]?.[0]), /\(\d,1,\d\)\[2\]/);
  });

  it("tests KPSS with forecast's trunc(3√n/13) lags, so this series takes one difference", () => {
    assert.match(String(answer(',,,,"models"', [1, 0, 1, 0, 1, 0, 3, 2, 3, 2, 3, 2])[1]?.[0]), /^ARIMA\(\d,1,\d\)/);
  });
});

describe("ARIMA.AUTO's refusals of a search", () => {
  it("answers #NUM! for every part once the fits spend the work budget", () => {
    const short = [1, 3, 2, 5, 4, 6, 5, 8, 7, 9, 8, 11];
    const parts: AutoOptions["part"][] = ["forecast", "summary", "models"];
    parts.forEach((part) => {
      const options: AutoOptions = { period: 1, horizon: 1, criterion: "aicc", part };
      assert.notEqual(arimaAutoOf(short, options), NUM_ERROR);
      assert.equal(arimaAutoOf(short, options, 0), NUM_ERROR);
    });
  });

  it("refuses more than 10,000 points before any work", () => {
    assert.deepEqual(
      answer(
        "",
        Array.from({ length: 10_001 }, () => 1),
      ),
      [["#NUM!"]],
    );
  });

  it("lists the failed fits but answers #NUM! where no model fits", () => {
    const longSeason = Array.from({ length: 192 }, (_, at) => 100 * Math.sin((at * Math.PI) / 32) + Math.sin(at));
    assert.deepEqual(answer(",64", longSeason), [["#NUM!"]]);
    assert.deepEqual(answer(',64,,,"summary"', longSeason), [["#NUM!"]]);
    const models = answer(',64,,,"models"', longSeason);
    assert.deepEqual(models[0], ["model", "Log Likelihood", "AIC", "AICc", "BIC"]);
    assert.ok(models.length > 1);
    models.slice(1).forEach((row) => assert.deepEqual(row.slice(1), ["#NUM!", "#NUM!", "#NUM!", "#NUM!"]));
  });

  it("forecasts one point when the horizon is left out", () => {
    const bare = answer("", [1, 3, 2]);
    assert.deepEqual(bare, answer(',1,1,"aicc","forecast"', [1, 3, 2]));
    assert.equal(bare.length, 2);
  });

  it("forecasts the horizon asked for", () => {
    assert.equal(answer(",,6").length, 7);
  });
});

describe("ARIMA.AUTO's criteria", () => {
  it("answers AICc +∞ where the points past the differencing leave no degree of freedom, as statsmodels", () => {
    const fit = { params: [1, 1, 1], logLikelihood: -2, burn: 0 };
    assert.equal(arimaCriteria({ ...fit, points: 4 }).aicc, Number.POSITIVE_INFINITY);
    assert.equal(arimaCriteria({ ...fit, points: 3 }).aicc, Number.POSITIVE_INFINITY);
    assert.equal(arimaCriteria({ ...fit, points: 10 }).aicc, 14);
  });
});
