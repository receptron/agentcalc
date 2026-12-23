// ETS.AUTO against statsmodels' ETSModel over the models statsforecast's AutoETS tries, as
// tests/tools/generate_ets_auto_reference.py fitted them: the same models are tried, each fit reaches at least
// the refined statsmodels log-likelihood, its criteria follow from it, and where the refined fits leave a clear winner
// the engine picks it; on the seasonal multiplicative series the chosen model's summary and seeded forecast are ETS's.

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
  near(row[3], (model.aicc ?? 0) + gain, `${model.code} AICc`);
  near(row[4], model.bic + gain, `${model.code} BIC`);
}

/** The chosen model's summary and seeded forecast equal ETS's for the first model listed. */
function assertParts(each: EtsAutoCase, code: string): void {
  const ets = (rest: string): CellValue[][] =>
    spilledBeside(
      `=ETS(A1:A${each.y.length},"${code}",${each.period === null ? "" : String(each.period)}${rest})`,
      each.y.map((value) => [value]),
    );
  const summary = formulaOf(each, ',,,"summary"');
  assert.deepEqual(summary[0]?.slice(0, 2), ["model", code]);
  assert.deepEqual(summary.slice(1), ets(',,"summary"'));
  assert.deepEqual(formulaOf(each, `,3,,"forecast",${SEED}`), ets(`,3,"forecast",${SEED}`));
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
    const winner = clearWinner(each.models);
    if (winner !== null) assert.equal(rows[1]?.[0], winner);
    if (each.shape === "multiplicative" && each.y.length >= 2 * (each.period ?? 1)) assertParts(each, String(rows[1]?.[0]));
  },
);
