// ETS.AUTO against statsmodels' ETSModel over the models statsforecast's AutoETS tries, as
// tests/tools/generate_ets_auto_reference.py fitted them: the same models are tried, each fit reaches at least
// the refined statsmodels log-likelihood, its criteria follow from it, and where the refined fits leave a clear winner
// the engine picks it; on the seasonal multiplicative series every row equals ETS's summary and the chosen model's
// parts are ETS's, and on the walk AIC and BIC choose different models whose parts are ETS's.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

interface ReferenceModel {
  code: string;
  llf: number;
  tightLlf: number;
  aic: number;
  aicc: number | null;
  bic: number;
}

interface EtsAutoCase {
  period: number | null;
  shape: string;
  y: number[];
  models: ReferenceModel[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isReferenceModel = (value: unknown): value is ReferenceModel =>
  isRecord(value) &&
  typeof value["code"] === "string" &&
  typeof value["llf"] === "number" &&
  typeof value["tightLlf"] === "number" &&
  typeof value["aic"] === "number" &&
  (value["aicc"] === null || typeof value["aicc"] === "number") &&
  typeof value["bic"] === "number";

const isEtsAutoCase = (value: unknown): value is EtsAutoCase =>
  isRecord(value) &&
  (value["period"] === null || typeof value["period"] === "number") &&
  typeof value["shape"] === "string" &&
  isNumberList(value["y"]) &&
  Array.isArray(value["models"]) &&
  value["models"].every(isReferenceModel);

// The engine's multistart may only improve on the refined statsmodels optimum.
const OBJECTIVE_SLACK = 1e-9;
// A criterion is recomputed from the log-likelihood, so it agrees to rounding.
const CRITERION_SHARE = 1e-9;
// A winner closer than this to the runner-up depends on which local optimum each fit reached.
const CLEAR_MARGIN = 1;
const MODELS_HEADER = ["model", "Log Likelihood", "AIC", "AICc", "BIC"];
const SEED = 7;
// ETS answers no simulated bounds past this horizon; a closed-form model has no such limit.
const SIMULATED_HORIZON_LIMIT = 1000;

const formulaOf = (each: EtsAutoCase, rest: string): CellValue[][] =>
  spilledBeside(
    `=ETS.AUTO(A1:A${each.y.length},${each.period === null ? "" : String(each.period)}${rest})`,
    each.y.map((value) => [value]),
  );

/** The reference's least-AICc model when it beats the runner-up clearly; null otherwise. */
function clearWinner(models: readonly ReferenceModel[]): string | null {
  const ranked = models.filter((model) => model.aicc !== null).toSorted((a, b) => (a.aicc ?? 0) - (b.aicc ?? 0));
  const [best, next] = ranked;
  if (best === undefined) return null;
  return next === undefined || (next.aicc ?? 0) - (best.aicc ?? 0) > CLEAR_MARGIN ? best.code : null;
}

const near = (actual: unknown, expected: number, label: string): void =>
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) <= CRITERION_SHARE * Math.max(1, Math.abs(expected)),
    `${label}: ${String(actual)} against ${expected}`,
  );

/** An engine row against the reference: a log-likelihood at least the refined one, and each criterion the reference's
 *  moved by the engine's gain in deviance. */
function assertRow(row: readonly CellValue[], model: ReferenceModel): void {
  const engine = Number(row[1]);
  assert.ok(engine >= model.tightLlf - OBJECTIVE_SLACK * Math.abs(model.tightLlf), `${model.code}: ${engine} against ${model.tightLlf}`);
  const gain = -2 * (engine - model.tightLlf);
  near(row[2], model.aic + gain, `${model.code} AIC`);
  if (model.aicc === null) assert.equal(row[3], "#NUM!", `${model.code} AICc`);
  else near(row[3], model.aicc + gain, `${model.code} AICc`);
  near(row[4], model.bic + gain, `${model.code} BIC`);
}

const etsOf = (each: EtsAutoCase, code: string, rest: string): CellValue[][] =>
  spilledBeside(
    `=ETS(A1:A${each.y.length},"${code}",${each.period === null ? "" : String(each.period)}${rest})`,
    each.y.map((value) => [value]),
  );

/** The model the criterion chooses, the least in its own column, whose summary and seeded forecast equal ETS's. */
function assertParts(each: EtsAutoCase, criterion: string): CellValue {
  const table = formulaOf(each, `,,"${criterion}","models"`);
  const column = MODELS_HEADER.findIndex((name) => name.toLowerCase() === criterion);
  const scores = table.slice(1).map((row) => Number(row[column]));
  assert.equal(scores[0], Math.min(...scores), `${criterion} ranks by its own column`);
  const code = String(table[1]?.[0]);
  const summary = formulaOf(each, `,,"${criterion}","summary"`);
  assert.deepEqual(summary[0]?.slice(0, 2), ["model", code]);
  assert.deepEqual(summary.slice(1), etsOf(each, code, ',,"summary"'));
  assert.deepEqual(formulaOf(each, `,3,"${criterion}","forecast",${SEED}`), etsOf(each, code, `,3,"forecast",${SEED}`));
  return code;
}

const CRITERION_LABELS = ["Log Likelihood", "AIC", "AICc", "BIC"];

/** Every row's log-likelihood and criteria equal ETS's own summary for that model. */
function assertRowsAreEts(each: EtsAutoCase, rows: readonly CellValue[][]): void {
  rows.slice(1).forEach((row) => {
    const summary = etsOf(each, String(row[0]), ',,"summary"');
    const reported = CRITERION_LABELS.map((label) => summary.find((line) => line[0] === label)?.[1]);
    assert.deepEqual(row.slice(1, 5), reported, String(row[0]));
  });
}

describeReference(
  "ETS.AUTO against statsmodels' ETSModel",
  pandasReference("ets-auto-reference.json", isEtsAutoCase),
  (each) => `${each.shape}, ${each.y.length} points, period ${String(each.period)}`,
  (each) => {
    const rows = formulaOf(each, ',,,"models"');
    const expected = each.models.filter((model) => model.aicc !== null);
    assert.deepEqual(rows[0], MODELS_HEADER);
    assert.equal(rows.length - 1, expected.length);
    const byCode = new Map(rows.slice(1).map((row) => [String(row[0]), row]));
    expected.forEach((model) => assertRow(byCode.get(model.code) ?? [], model));
    if (expected.length < each.models.length) {
      const byAic = new Map(
        formulaOf(each, ',,"aic","models"')
          .slice(1)
          .map((row) => [String(row[0]), row]),
      );
      assert.equal(byAic.size, each.models.length);
      each.models.forEach((model) => assertRow(byAic.get(model.code) ?? [], model));
    }
    const winner = clearWinner(each.models);
    if (winner !== null) assert.equal(rows[1]?.[0], winner);
    if (each.shape === "multiplicative" && each.y.length >= 2 * (each.period ?? 1)) {
      assertParts(each, "aicc");
      assertRowsAreEts(each, rows);
      assert.deepEqual(formulaOf(each, `,${SIMULATED_HORIZON_LIMIT + 1}`), [["#NUM!"]]);
    }
    if (each.shape === "walk") {
      assert.notEqual(assertParts(each, "aic"), assertParts(each, "bic"));
      assert.equal(formulaOf(each, `,${SIMULATED_HORIZON_LIMIT + 1},"bic"`).length, SIMULATED_HORIZON_LIMIT + 2);
    }
  },
);
