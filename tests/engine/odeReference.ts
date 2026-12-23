// The ODE suites' scipy fixtures: each case's formula, the rows scipy answers (null where scipy fails), and the
// tolerance it ran with, under the key that fixture names it; the rows are checked to a share of that tolerance.

import assert from "node:assert/strict";
import { isMatrix } from "./fixtureGuards.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { isNear } from "./tableNumbers.ts";

export type OdeCase<Tolerance extends string> = { formula: string; rows: number[][] | null } & Record<Tolerance, number>;

export function odeCases<Tolerance extends string>(fileName: string, tolerance: Tolerance): OdeCase<Tolerance>[] {
  const isCase = (value: unknown): value is OdeCase<Tolerance> =>
    isObject(value) &&
    typeof Reflect.get(value, "formula") === "string" &&
    typeof Reflect.get(value, tolerance) === "number" &&
    (Reflect.get(value, "rows") === null || isMatrix(Reflect.get(value, "rows")));
  return referenceCases(fileName, isCase);
}

export const spilled = (formula: string): unknown[][] => spilledBeside(formula, [[""]]);

/** Every expected entry is matched by the answer's entry within `agreement`, relative beyond 1. */
export const expectRowsAgree = (answer: unknown[][], rows: number[][], agreement: number): void =>
  rows.forEach((row, r) =>
    row.forEach((expected, c) => assert.ok(isNear(answer[r]?.[c], expected, agreement), `row ${r} column ${c}: ${String(answer[r]?.[c])} vs ${expected}`)),
  );
