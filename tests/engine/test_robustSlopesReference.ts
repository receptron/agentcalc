// THEILSLOPES and SIEGELSLOPES against scipy's theilslopes and siegelslopes over the points
// tests/tools/generate_robust_slopes_reference.py drew: every number within a relative 1e-12 of scipy's
// (the medians pick scipy's own values, so most agree exactly), and the error where scipy answers NaN.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isCellList, isNumberList, pandasReference } from "./pandasReference.ts";

type Answer = string | (number | string)[];

interface RobustCase {
  shape: string;
  xs: number[];
  ys: number[];
  alpha: number;
  theil: Answer;
  siegel: { hierarchical: Answer; separate: Answer };
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isAnswer = (value: unknown): value is Answer => typeof value === "string" || isCellList(value);

const isRobustCase = (value: unknown): value is RobustCase =>
  isRecord(value) &&
  typeof value["shape"] === "string" &&
  isNumberList(value["xs"]) &&
  isNumberList(value["ys"]) &&
  typeof value["alpha"] === "number" &&
  isAnswer(value["theil"]) &&
  isRecord(value["siegel"]) &&
  isAnswer(value["siegel"]["hierarchical"]) &&
  isAnswer(value["siegel"]["separate"]);

const RELATIVE_TOLERANCE = 1e-12;

const agrees = (actual: CellValue | undefined, expected: number | string): boolean =>
  typeof expected === "number" && typeof actual === "number"
    ? Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.max(Math.abs(expected), Number.MIN_VALUE)
    : actual === expected;

/** The values row of what `formula` spills beside y down column A and x down column B, or its error. */
function spilledValues(formula: string, each: RobustCase): CellValue[] {
  const answer = spilledBeside(
    formula,
    each.ys.map((y, row) => [y, each.xs[row] ?? 0]),
  );
  return answer.length === 1 ? (answer[0] ?? []) : (answer[1] ?? []);
}

function assertAgrees(actual: readonly CellValue[], expected: Answer, label: string): void {
  const cells = typeof expected === "string" ? [expected] : expected;
  assert.equal(actual.length, cells.length, `${label}: ${JSON.stringify(actual)}`);
  cells.forEach((cell, at) => assert.ok(agrees(actual[at], cell), `${label} ${at}: ${String(actual[at])} vs ${cell}`));
}

describeReference(
  "THEILSLOPES and SIEGELSLOPES against scipy",
  pandasReference("robust-slopes-reference.json", isRobustCase),
  (each) => `${each.shape}, ${each.xs.length} points, alpha ${each.alpha}`,
  (each) => {
    const ranges = `A1:A${each.ys.length},B1:B${each.xs.length}`;
    assertAgrees(spilledValues(`=THEILSLOPES(${ranges},${each.alpha})`, each), each.theil, "theil");
    assertAgrees(spilledValues(`=SIEGELSLOPES(${ranges})`, each), each.siegel.hierarchical, "siegel hierarchical");
    assertAgrees(spilledValues(`=SIEGELSLOPES(${ranges},"separate")`, each), each.siegel.separate, "siegel separate");
  },
);
