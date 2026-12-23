// ETS.AUTO: the models it tries, its choice, its parts and its refusals.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { CANDIDATE_CODES, etsCandidateSpecs, rankedCandidates } from "../../src/engine/functions/ets-auto-math.ts";
import { etsInformation } from "../../src/engine/functions/ets-forecast-math.ts";
import { shortName } from "../../src/engine/functions/ets-model-math.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const SEASON = 4;
const POINTS = 20;
const positive: number[] = Array.from({ length: POINTS }, (_, t) => 30 + t + 6 * Math.sin((Math.PI * t) / 2) + ((t * 7) % 5) / 2);
const shifted = positive.map((value) => value - 40);

const column = (values: readonly StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const auto = (values: readonly StoredCellValue[], rest = ""): CellValue[][] => spilledBeside(`=ETS.AUTO(A1:A${values.length}${rest})`, column(values));
const codes = (values: readonly number[], rest: string): string[] =>
  auto(values, rest)
    .slice(1)
    .map((row) => String(row[0]));

describe("ETS.AUTO's models", () => {
  it("tries AutoETS's models: without a period no season, with one every season", () => {
    assert.deepEqual(codes(positive, ',,,,"models"').toSorted(), ["AAN", "AAdN", "ANN", "MAN", "MAdN", "MNN"]);
    const seasonal = codes(positive, `,${SEASON},,,"models"`);
    assert.equal(seasonal.length, 15);
    assert.ok(!seasonal.some((code) => code.startsWith("A") && code.endsWith("M")), "no additive error with a multiplicative season");
  });

  it("leaves out multiplicative parts over values at or below 0, and seasons with fewer than two of them", () => {
    assert.ok(codes(shifted, `,${SEASON},,,"models"`).every((code) => !code.includes("M")));
    assert.ok(codes(positive.slice(0, 2 * SEASON - 1), `,${SEASON},,,"models"`).every((code) => code.endsWith("N")));
  });

  it("ranks by the criterion, least first", () => {
    ["aicc", "aic", "bic"].forEach((criterion) => {
      const table = auto(positive, `,${SEASON},,"${criterion}","models"`);
      assert.deepEqual(table[0], ["model", "Log Likelihood", "AIC", "AICc", "BIC"]);
      assert.equal(table.length, 16, criterion);
      const at = table[0]?.findIndex((name) => String(name).toLowerCase() === criterion) ?? -1;
      const scores = table.slice(1).map((row) => row[at]);
      assert.ok(
        scores.every((score) => typeof score === "number" && Number.isFinite(score)),
        criterion,
      );
      assert.deepEqual(
        scores,
        scores.toSorted((a, b) => Number(a) - Number(b)),
        criterion,
      );
    });
  });

  it("admits a season at exactly two periods and multiplicative parts above 0 only", () => {
    const eight = [2, 5, 1, 7, 4, 8, 3, 6];
    assert.equal(codes(eight, `,${SEASON},,"aic","models"`).length, 15);
    assert.deepEqual(codes([0, ...eight.slice(1)], `,${SEASON},,"aic","models"`).toSorted(), ["AAA", "AAN", "AAdA", "AAdN", "ANA", "ANN"]);
  });

  it("answers ETS's summary and forecast for the model each criterion chooses", () => {
    const eight = [2, 5, 1, 7, 4, 8, 3, 6];
    ["aicc", "aic", "bic"].forEach((criterion) => {
      const chosen = String(auto(eight, `,${SEASON},,"${criterion}","models"`)[1]?.[0]);
      const ets = (rest: string): CellValue[][] => spilledBeside(`=ETS(A1:A8,"${chosen}",${SEASON}${rest})`, column(eight));
      const summary = auto(eight, `,${SEASON},,"${criterion}","summary"`);
      assert.deepEqual(summary[0]?.slice(0, 2), ["model", chosen]);
      assert.deepEqual(summary.slice(1), ets(',,"summary"'));
      assert.deepEqual(auto(eight, `,${SEASON},2,"${criterion}",,5`), ets(",2,,5"));
    });
    assert.notEqual(auto(eight, `,${SEASON},,"aicc","models"`)[1]?.[0], auto(eight, `,${SEASON},,"bic","models"`)[1]?.[0]);
  });
});

describe("ETS.AUTO's search order and criteria", () => {
  it("tries the models in AutoETS's order, the damped trend before the undamped one", () => {
    const order = ["ANN", "ANA", "AAdN", "AAN", "AAdA", "AAA", "MNN", "MNA", "MNM", "MAdN", "MAN", "MAdA", "MAA", "MAdM", "MAM"];
    assert.deepEqual(CANDIDATE_CODES, order);
    assert.deepEqual(etsCandidateSpecs(positive, SEASON, () => true).map(shortName), order);
  });

  it("keeps the earlier model on a tie", () => {
    const tied = etsInformation(-10, 2, POINTS);
    const ranked = rankedCandidates(
      CANDIDATE_CODES.map((code) => ({ code, information: tied })),
      "aicc",
    );
    assert.deepEqual(Array.isArray(ranked) ? ranked.map((each) => each.code) : ranked, CANDIDATE_CODES);
  });

  it("fits no season past period 24, as AutoETS", () => {
    const long = Array.from({ length: 60 }, (_, t) => 10 + (t % 7));
    assert.ok(etsCandidateSpecs(long, 24, () => true).some((spec) => !shortName(spec).endsWith("N")));
    assert.deepEqual(etsCandidateSpecs(long, 25, () => true).map(shortName), ["ANN", "AAdN", "AAN", "MNN", "MAdN", "MAN"]);
  });

  it("answers AICc +∞ where points − k − 1 is not above 0, as statsmodels", () => {
    assert.equal(etsInformation(-2, 2, 4).aicc, Number.POSITIVE_INFINITY);
    assert.equal(etsInformation(-2, 2, 3).aicc, Number.POSITIVE_INFINITY);
    assert.equal(etsInformation(-2, 2, 6).aicc, 4 + 2 * 3 * 6 * 0.5);
  });

  it("never chooses a model whose AICc has no degrees of freedom, but lists it under AIC with AICc #NUM!", () => {
    assert.deepEqual(codes([2, 5, 1, 7, 4], ',,,,"models"').toSorted(), ["ANN", "MNN"]);
    assert.deepEqual(auto([2, 5]), [["#NUM!"]]);
    const byAic = auto([2, 5], ',,,"aic","models"');
    assert.ok(byAic.length > 1);
    byAic.slice(1).forEach((row) => assert.equal(row[3], "#NUM!"));
  });
});

describe("ETS.AUTO's answer", () => {
  it("answers the chosen model's summary and forecast as ETS does", () => {
    const summary = auto(positive, `,${SEASON},,,"summary"`);
    const [label, code] = summary[0] ?? [];
    assert.equal(label, "model");
    const ets = (rest: string): CellValue[][] => spilledBeside(`=ETS(A1:A${POINTS},"${String(code)}",${SEASON}${rest})`, column(positive));
    assert.deepEqual(summary.slice(1), ets(',,"summary"'));
    assert.deepEqual(auto(positive, `,${SEASON},3`), ets(",3"));
  });

  it("refuses a period that is not a whole number from 1, an unknown criterion or part, and a missing point", () => {
    ["0", "1.5", "-4"].forEach((period) => assert.deepEqual(auto(positive, `,${period}`), [["#NUM!"]], period));
    assert.deepEqual(auto(positive, ',,,"hqic"'), [["#VALUE!"]]);
    assert.deepEqual(auto(positive, ',,,,"table"'), [["#VALUE!"]]);
    assert.deepEqual(auto([1, "", 3, 4]), [["#VALUE!"]]);
  });

  it("forecasts one step when the horizon is left out, and refuses a horizon of 0 or past 10,000", () => {
    const eight = [2, 5, 1, 7, 4, 8, 3, 6];
    const bare = auto(eight);
    assert.deepEqual(bare, auto(eight, ",,1"));
    assert.equal(bare.length, 2);
    ["0", "10001"].forEach((horizon) => assert.deepEqual(auto(eight, `,,${horizon}`), [["#NUM!"]], horizon));
  });

  it("answers ETS's AICc #NUM! without degrees of freedom", () => {
    const summary = spilledBeside('=ETS(A1:A2,"ANN",,,"summary")', column([2, 5]));
    assert.deepEqual(summary.find((row) => row[0] === "AICc")?.slice(0, 2), ["AICc", "#NUM!"]);
  });

  it("reads period 1 as no period, and refuses a seed that is not a whole number from 0 below 2^32", () => {
    assert.deepEqual(auto(positive, ",1"), auto(positive));
    ["-1", "0.5", "4294967296"].forEach((seed) => assert.deepEqual(auto(positive, `,,,,,${seed}`), [["#NUM!"]], seed));
  });

  it("is #NUM! when no model fits so few points", () => {
    assert.deepEqual(auto([5]), [["#NUM!"]]);
  });
});
