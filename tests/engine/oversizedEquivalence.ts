// Generated sheets for the readers that keep a reference too large to lay out as its stored cells. The cells sit in
// the first columns of the first rows, so the reference to just those rows and columns lays the same cells out in the
// same reading order as the full-width one keeps them; its last row is always blank, as the full-width one always
// holds blank places. Each sheet draws its own rows and row lengths, so the sheets' stored places fall out of step.

import assert from "node:assert/strict";
import type { SheetData } from "../../src/engine/index.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { TALL } from "./oversizedSheets.ts";
import { pick, runSeededChecks, type Random } from "./seededRandom.ts";

export type Cell = SheetData["data"][number][number];

const [MIN_ROWS, MORE_ROWS, SPAN] = [2, 4, 3];
export const huge = (sheet: string): string => `${sheet}!A1:XFD${TALL}`;
export const laidOut = (sheet: string): string => `${sheet}!A1:C${MIN_ROWS + MORE_ROWS}`;

const ERROR_CELLS: Cell[] = [{ v: "=1/0" }, { v: "=NA()" }];
// Error cells are rare, so most generated formulas answer a value rather than an error.
const ERROR_ODDS = 0.02;

/** A sheet of `cells` drawn at random, an error cell now and then. */
export const generatedSheet = (random: Random, name: string, cells: readonly Cell[]): SheetData => ({
  name,
  data: Array.from({ length: MIN_ROWS + Math.floor(random() * MORE_ROWS) }, () =>
    Array.from({ length: 1 + Math.floor(random() * SPAN) }, () => (random() < ERROR_ODDS ? pick(random, ERROR_CELLS) : pick(random, cells))),
  ),
});

/** `formula` with each `@` and sheet name written as `reference` gives it. */
const written = (formula: string, reference: (sheet: string) => string): string =>
  `=${formula.replaceAll(/@([A-Z])/g, (_, sheet: string) => reference(sheet))}`;

const isErrorText = (answer: unknown): boolean => typeof answer === "string" && answer.startsWith("#");

/** Each formula over the full-width references beside the same formula over the cells laid out, on the sheets each
 *  seed draws; every formula must answer more than an error at least once, or the check compared only errors. */
export function storedAgreesWithLaidOut(seed: number, seeds: number, formulas: readonly string[], sheetsOf: (random: Random) => SheetData[]): void {
  const answered = formulas.map(() => 0);
  runSeededChecks(seed, seeds, [
    (random, where) => {
      const answers = valuesOn(
        sheetsOf(random),
        formulas.flatMap((formula) => [written(formula, huge), written(formula, laidOut)]),
      );
      formulas.forEach((formula, at) => {
        assert.deepEqual(answers[2 * at], answers[2 * at + 1], `${where} ${formula}`);
        if (!isErrorText(answers[2 * at])) answered[at] = (answered[at] ?? 0) + 1;
      });
    },
  ]);
  formulas.forEach((formula, at) => assert.ok((answered[at] ?? 0) > 0, `${formula} answered only errors`));
}
