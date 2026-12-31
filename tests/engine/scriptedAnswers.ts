// Answers on the passed-reference sheet while RAND answers a script, each beside the draws it took.

import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";
import { SPREADSHEET_ERRORS } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

export const SCRIPT = [0.3, 0.8, 0.6, 0.1, 0.9];

/** What `formula` (no `=`) answers while RAND answers `script` in turn, and how many draws it took. */
export const measured = (formula: string, script: readonly number[] = SCRIPT): [CellValue, number] => {
  const { answer: value, draws } = withScriptedDraws(script, () => answer(`=${formula}`));
  return [value, draws];
};

const ERROR_ANSWERS: readonly unknown[] = SPREADSHEET_ERRORS;

/** A measured answer equals the oracle's and draws as often; where the answer is an error, which may stop a later draw
 *  the oracle took, it draws no more. */
export function assertMeasuredAsOracle([value, draws]: [CellValue, number], [expected, expectedDraws]: [CellValue, number], message: string): void {
  assert.deepEqual(value, expected, message);
  if (ERROR_ANSWERS.includes(expected)) assert.ok(draws <= expectedDraws, message);
  else assert.equal(draws, expectedDraws, message);
}

/** `formula` (no `=`) measured under `script` against `oracle` measured under it, by `assertMeasuredAsOracle`, each
 *  failure naming the seed that generated it. */
export function assertFormulaAsOracle(formula: string, oracle: string, script: readonly number[], seed: number): void {
  assertMeasuredAsOracle(measured(formula, script), measured(oracle, script), `seed ${seed}: ${formula}`);
}

/** What `formula` (no `=`) answers from the engine's own stream, then what it answers while RAND answers `script`, and
 *  that run's draws. */
export const measuredBesideOwnStream = (formula: string, script: readonly number[]): [CellValue, CellValue, number] => {
  const [scripted, draws] = measured(formula, script);
  return [answer(`=${formula}`), scripted, draws];
};
