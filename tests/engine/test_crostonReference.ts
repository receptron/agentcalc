// CROSTON against statsforecast's CrostonClassic, CrostonSBA, CrostonOptimized, TSB and ADIDA over the series
// tests/tools/generate_croston_reference.py drew, the forecast repeated for each step. The smoothing it is given
// agrees within a relative 1e-12. The searched smoothing (optimized, adida) agrees within 1e-12 with the
// generator's unfused port of ses.cpp, and within 1e-7 with statsforecast's fused arm64 build where the squared
// errors are not flat in alpha; where they are, its search follows rounding noise (see the generator).

import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { describeReference, isNumberList, pandasReference } from "./pandasReference.ts";

const ANSWERS = ["classic", "sba", "optimized", "adida", "tsb", "classic_at"];
const HORIZON = 3;

interface CrostonCase {
  shape: string;
  values: number[];
  alpha_d: number;
  alpha_p: number;
  alpha: number;
  classic: number;
  sba: number;
  optimized: number;
  adida: number;
  tsb: number;
  classic_at: number;
  optimized_port: number;
  optimized_flat: boolean;
  adida_port: number;
  adida_flat: boolean;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

const isCrostonCase = (value: unknown): value is CrostonCase =>
  isRecord(value) &&
  typeof value["shape"] === "string" &&
  isNumberList(value["values"]) &&
  ["alpha_d", "alpha_p", "alpha", "optimized_port", "adida_port", ...ANSWERS].every((key) => typeof value[key] === "number") &&
  typeof value["optimized_flat"] === "boolean" &&
  typeof value["adida_flat"] === "boolean";

const TIGHT = 1e-12;
const SEARCHED = 1e-7;

const close = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected);

function assertFlat(formula: string, each: CrostonCase, expected: number, tolerance = TIGHT): void {
  const answer = spilledBeside(
    formula,
    each.values.map((value) => [value]),
  );
  assert.equal(answer.length, HORIZON, formula);
  answer.forEach((row) => assert.ok(close(row[0], expected, tolerance), `${formula}: ${String(row[0])} vs ${expected}`));
}

describeReference(
  "CROSTON against statsforecast",
  pandasReference("croston-reference.json", isCrostonCase),
  (each) => `${each.shape}, ${each.values.length} points`,
  (each) => {
    const range = `A1:A${each.values.length}`;
    assertFlat(`=CROSTON(${range},"classic",${HORIZON})`, each, each.classic);
    assertFlat(`=CROSTON(${range},"sba",${HORIZON})`, each, each.sba);
    assertFlat(`=CROSTON(${range},"optimized",${HORIZON})`, each, each.optimized_port);
    assertFlat(`=CROSTON(${range},"adida",${HORIZON})`, each, each.adida_port);
    if (!each.optimized_flat) assertFlat(`=CROSTON(${range},"optimized",${HORIZON})`, each, each.optimized, SEARCHED);
    if (!each.adida_flat) assertFlat(`=CROSTON(${range},"adida",${HORIZON})`, each, each.adida, SEARCHED);
    assertFlat(`=CROSTON(${range},"tsb",${HORIZON},{${each.alpha_d},${each.alpha_p}})`, each, each.tsb);
    assertFlat(`=CROSTON(${range},"classic",${HORIZON},${each.alpha})`, each, each.classic_at);
  },
);
