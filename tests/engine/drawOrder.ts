// Where a formula's draws sit in the cell's stream: the first draws of a cell, and how many a formula takes before a
// RAND() written after it.

import { answer } from "./passedReferenceSheet.ts";

const DRAWS = 4;
const SEPARATOR = "|";

/** The first draws of a cell's calculation, in order. */
export const firstDraws = (): number[] =>
  String(answer(`=${Array.from({ length: DRAWS }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`))
    .split(SEPARATOR)
    .map(Number);

/** How many draws `formula` takes before a RAND() written after it. */
export function drawsBefore(formula: string): number {
  const last = String(answer(`=${formula}&"${SEPARATOR}"&RAND()`))
    .split(SEPARATOR)
    .at(-1);
  return firstDraws().indexOf(Number(last));
}
