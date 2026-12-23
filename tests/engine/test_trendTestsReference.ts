// MANNKENDALL.TEST against pymannkendall and JONCKHEERE.TEST against statsmodels over the series
// tests/tools/generate_trend_tests_reference.py drew: each number within a relative 1e-9 (p-values within 1e-15
// absolute too, as pymannkendall forms 1 − Φ(|z|) where the engine takes the tail itself), the labels and h exactly,
// and #DIV/0! where the reference divides by zero or answers a non-finite number.

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isCellList, pandasReference } from "./pandasReference.ts";

const VARIANTS = ["original", "hamed_rao", "yue_wang", "seasonal"] as const;
const ALTERNATIVES = ["larger", "smaller", "two-sided"] as const;

type Answer = (string | number | boolean | null)[] | null;

interface MkCase {
  kind: "mk";
  shape: string;
  values: (number | null)[];
  alpha: number;
  period: number;
  answers: Record<(typeof VARIANTS)[number], Answer>;
}

interface JtCase {
  kind: "jt";
  samples: number[][];
  answers: Record<(typeof ALTERNATIVES)[number], (number | null)[] | null>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const isAnswer = (value: unknown): value is Answer =>
  value === null || (Array.isArray(value) && value.every((cell) => cell === null || ["string", "number", "boolean"].includes(typeof cell)));

const isMkCase = (value: unknown): value is MkCase =>
  isRecord(value) &&
  value["kind"] === "mk" &&
  isCellList(value["values"]) &&
  typeof value["alpha"] === "number" &&
  typeof value["period"] === "number" &&
  isRecord(value["answers"]) &&
  VARIANTS.every((variant) => isRecord(value["answers"]) && isAnswer(value["answers"][variant]));

const isJtCase = (value: unknown): value is JtCase =>
  isRecord(value) &&
  value["kind"] === "jt" &&
  Array.isArray(value["samples"]) &&
  value["samples"].every(isCellList) &&
  isRecord(value["answers"]) &&
  ALTERNATIVES.every((alternative) => isRecord(value["answers"]) && isAnswer(value["answers"][alternative]));

const RELATIVE_TOLERANCE = 1e-9;
const P_FLOOR = 1e-15;
const P_AT = 2;

const agrees = (actual: CellValue | undefined, expected: string | number | boolean | null, floor: number): boolean =>
  typeof expected === "number" && typeof actual === "number"
    ? Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected) + floor
    : actual === expected;

function assertSpill(cells: CellValue[][], expected: Answer, label: string, pAt: number): void {
  if (expected === null || expected.includes(null)) {
    assert.deepEqual(cells, [["#DIV/0!"]], label);
    return;
  }
  const values = cells.map((row) => row[1]);
  assert.equal(values.length, expected.length, `${label}: ${JSON.stringify(cells)}`);
  expected.forEach((cell, at) => assert.ok(agrees(values[at], cell, at === pAt ? P_FLOOR : 0), `${label} ${at}: ${String(values[at])} vs ${String(cell)}`));
}

describeReference(
  "MANNKENDALL.TEST against pymannkendall",
  pandasReference("trend-tests-reference.json", isMkCase),
  (each) => `${each.shape}, ${each.values.length} points, alpha ${each.alpha}`,
  (each) => {
    const rows = each.values.map((value) => [value ?? ""]);
    VARIANTS.forEach((variant) => {
      const period = variant === "seasonal" ? `,${each.period}` : "";
      const formula = `=MANNKENDALL.TEST(A1:A${each.values.length},"${variant}",${each.alpha}${period})`;
      assertSpill(spilledBeside(formula, rows), each.answers[variant], formula, P_AT);
    });
  },
);

describeReference(
  "JONCKHEERE.TEST against statsmodels",
  pandasReference("trend-tests-reference.json", isJtCase),
  (each) => `${each.samples.length} groups`,
  (each) => {
    const rows = each.samples.flatMap((sample, group) => sample.map((value) => [value, group + 1]));
    ALTERNATIVES.forEach((alternative) => {
      const formula = `=JONCKHEERE.TEST(A1:A${rows.length},B1:B${rows.length},"${alternative}")`;
      assertSpill(spilledBeside(formula, rows), each.answers[alternative], formula, 1);
    });
  },
);
