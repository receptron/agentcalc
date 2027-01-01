// TAYLOR's coefficients as a cell spills them, and their check against reference coefficients one by one.

import { it } from "node:test";
import assert from "node:assert/strict";
import { spilledColumnBeside } from "./formulaAnswers.ts";

/** Whether every cell holds a number. */
export const isNumbers = (cells: readonly unknown[]): cells is number[] => cells.every((cell) => typeof cell === "number");

/** The column `TAYLOR(LAMBDA(x,body),0,order)` spills. */
export const taylorAt = (body: string, order: number): unknown[] => spilledColumnBeside(`=TAYLOR(LAMBDA(x,${body}),0,${order})`, [[0]]);

/** Within `relative` of the reference's size, plus `absolute`. */
export const closeTo =
  (relative: number, absolute = 0) =>
  (value: number, reference: number): boolean =>
    Math.abs(value - reference) <= relative * Math.abs(reference) + absolute;

/** `formula` spills as many numbers as `expected`, the k-th one `isClose` to the k-th reference, each failure naming
 *  the formula and k. */
export function assertSeriesNear(
  formula: string,
  expected: readonly (number | null)[],
  isClose: (value: number, reference: number, k: number) => boolean,
): void {
  const answer = spilledColumnBeside(formula, [[0]]);
  assert.ok(isNumbers(answer) && answer.length === expected.length, `${formula}: ${JSON.stringify(answer)}`);
  answer.forEach((value, k) => {
    const reference = expected[k] ?? Number.NaN;
    assert.ok(isClose(value, reference, k), `${formula} at k = ${k}: ${value}, mpmath ${reference}`);
  });
}

/** Registers a test per formula that it spills #NUM! beside [[0]], titled `refuses <formula><detail>`. */
export const itRefuses = (formulas: readonly string[], detail = ""): void =>
  formulas.forEach((formula) => {
    it(`refuses ${formula}${detail}`, () => assert.deepEqual(spilledColumnBeside(formula, [[0]]), ["#NUM!"]));
  });

/** Registers `answers <body>` for each answered body, spilling its expected column, and `refuses <body>` for each refused
 *  one, spilling #NUM!; TAYLOR works each body at 0 to its order. */
export function itAnswersAndRefuses(
  answered: readonly (readonly [string, number, readonly number[]])[],
  refused: readonly (readonly [string, number])[],
): void {
  answered.forEach(([body, order, expected]) => {
    it(`answers ${body}`, () => assert.deepEqual(taylorAt(body, order), expected));
  });
  refused.forEach(([body, order]) => {
    it(`refuses ${body}`, () => assert.deepEqual(taylorAt(body, order), ["#NUM!"]));
  });
}
