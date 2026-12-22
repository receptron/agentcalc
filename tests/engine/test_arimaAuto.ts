import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  differencesNeeded,
  MAX_D,
  MAX_MODELS,
  neighbours,
  seasonalStrength,
  startModels,
  stepwiseSearch,
  type AutoOrders,
} from "../../src/engine/functions/arima-auto-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const orders = (p: number, q: number, seasonalP: number, seasonalQ: number, constant: boolean): AutoOrders => ({ p, q, seasonalP, seasonalQ, constant });
const key = ({ p, q, seasonalP, seasonalQ, constant }: AutoOrders): string => `${p}${q}${seasonalP}${seasonalQ}${constant ? "c" : ""}`;
const distance = (target: AutoOrders) => (candidate: AutoOrders) =>
  Math.abs(candidate.p - target.p) +
  Math.abs(candidate.q - target.q) +
  Math.abs(candidate.seasonalP - target.seasonalP) +
  Math.abs(candidate.seasonalQ - target.seasonalQ) +
  (candidate.constant === target.constant ? 0 : 1);

describe("ARIMA.AUTO's stepwise search", () => {
  it("starts from auto.arima's models, the constant-free null model last", () => {
    assert.deepEqual(startModels({ seasonal: true, constantAllowed: true }).map(key), ["2211c", "0000c", "1010c", "0001c", "0000"]);
    assert.deepEqual(startModels({ seasonal: false, constantAllowed: false }).map(key), ["2200", "0000", "1000", "0100"]);
  });

  it("steps the seasonal orders, then the plain ones, then the constant, within the bounds", () => {
    assert.deepEqual(neighbours(orders(0, 0, 0, 0, true), { seasonal: false, constantAllowed: true }).map(key), ["1000c", "0100c", "1100c", "0000"]);
    assert.deepEqual(neighbours(orders(5, 5, 2, 2, false), { seasonal: true, constantAllowed: false }).map(key), [
      "5512",
      "5521",
      "5511",
      "4522",
      "5422",
      "4422",
    ]);
  });

  it("walks to the least criterion, fitting each model once", () => {
    const target = orders(4, 1, 2, 0, false);
    const { visits, best } = stepwiseSearch({ seasonal: true, constantAllowed: true }, distance(target));
    assert.equal(best && key(best.orders), key(target));
    assert.equal(new Set(visits.map((visit) => key(visit.orders))).size, visits.length);
  });

  it("stops at the model budget", () => {
    const calls = { count: 0 };
    const { visits } = stepwiseSearch({ seasonal: true, constantAllowed: true }, () => -(calls.count += 1));
    assert.equal(visits.length, MAX_MODELS);
  });

  it("has no best when no fit succeeds, and tries no neighbour", () => {
    const { visits, best } = stepwiseSearch({ seasonal: false, constantAllowed: true }, () => null);
    assert.equal(best, undefined);
    assert.equal(visits.length, startModels({ seasonal: false, constantAllowed: true }).length);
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

  it("measures the seasonal strength in [0, 1]", () => {
    assert.equal(seasonalStrength([1, -1, 1, -1], [0, 0, 0, 0]), 1);
    assert.equal(seasonalStrength([0, 0, 0], [0, 0, 0]), 0);
    assert.equal(seasonalStrength([0, 0, 0, 0], [1, -1, 1, -1]), 0);
  });
});

const series = Array.from({ length: 40 }, (_, at) => 10 + Math.sin(at) + 0.1 * at);
const column = (values: readonly (number | string)[]) => values.map((value) => [value]);
const answer = (args: string, values: readonly (number | string)[] = series) =>
  spilledBeside(`=ARIMA.AUTO(A1:A${values.length}${args})`, column(values));

describe("ARIMA.AUTO's arguments and parts", () => {
  it("refuses a missing point, a bad period, criterion or part", () => {
    assert.deepEqual(answer("", [...series.slice(0, 10), "x", ...series.slice(11)]), [["#VALUE!"]]);
    assert.deepEqual(answer(",1.5"), [["#NUM!"]]);
    assert.deepEqual(answer(",0"), [["#NUM!"]]);
    assert.deepEqual(answer(',,,"hqic"'), [["#VALUE!"]]);
    assert.deepEqual(answer(',,,,"fit"'), [["#VALUE!"]]);
  });

  it("labels the chosen model in its summary and lists every model tried", () => {
    const summary = answer(',,,,"summary"');
    assert.equal(summary[0]?.[0], "model");
    assert.match(String(summary[0]?.[1]), /^ARIMA\(\d,\d,\d\)/);
    const models = answer(',,,"bic","models"');
    assert.deepEqual(models[0], ["model", "Log Likelihood", "AIC", "AICc", "BIC"]);
    assert.ok(models.slice(1).some((row) => row[0] === summary[0]?.[1]));
  });

  it("forecasts the horizon asked for", () => {
    assert.equal(answer(",,6").length, 7);
  });
});
