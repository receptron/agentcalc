// ETS.AUTO against statsmodels' ETSModel over the models statsforecast's AutoETS tries, as
// tests/tools/generate_ets_auto_reference.py fitted them: the same models are tried, each fit reaches at least
// statsmodels' own log-likelihood, and where the refined fits leave a clear winner the engine picks it.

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

// The engine's multistart may only improve on statsmodels' optimum.
const OBJECTIVE_SLACK = 1e-9;
// A winner closer than this to the runner-up depends on which local optimum each fit reached.
const CLEAR_MARGIN = 1;

/** The model codes and log-likelihoods ETS.AUTO's "models" part answers. */
function engineModels(each: EtsAutoCase): Map<string, number> {
  const period = each.period === null ? "" : String(each.period);
  const rows: CellValue[][] = spilledBeside(
    `=ETS.AUTO(A1:A${each.y.length},${period},,,"models")`,
    each.y.map((value) => [value]),
  );
  return new Map(rows.slice(1).map((row) => [String(row[0]), Number(row[1])]));
}

/** The reference's least-AICc model when it beats the runner-up clearly; null otherwise. */
function clearWinner(models: readonly ReferenceModel[]): string | null {
  const ranked = models.filter((model) => model.aicc !== null).toSorted((a, b) => (a.aicc ?? 0) - (b.aicc ?? 0));
  const [best, next] = ranked;
  if (best === undefined) return null;
  return next === undefined || (next.aicc ?? 0) - (best.aicc ?? 0) > CLEAR_MARGIN ? best.code : null;
}

describeReference(
  "ETS.AUTO against statsmodels' ETSModel",
  pandasReference("ets-auto-reference.json", isEtsAutoCase),
  (each) => `${each.shape}, ${each.y.length} points, period ${String(each.period)}`,
  (each) => {
    const models = engineModels(each);
    const expected = each.models.filter((model) => model.aicc !== null);
    assert.deepEqual([...models.keys()].toSorted(), expected.map((model) => model.code).toSorted());
    expected.forEach((model) => {
      const engine = models.get(model.code) ?? Number.NaN;
      assert.ok(engine >= model.llf - OBJECTIVE_SLACK * Math.abs(model.llf), `${model.code}: ${engine} against ${model.llf}`);
    });
    const winner = clearWinner(each.models);
    if (winner !== null) assert.equal([...models.keys()][0], winner);
  },
);
