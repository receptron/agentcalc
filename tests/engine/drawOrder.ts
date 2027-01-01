// Where a formula's draws sit in the cell's stream: the first draws of a cell, and how many a formula takes before a
// RAND() written after it.

import assert from "node:assert/strict";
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

/** A measure of what `formula` (no `=`) answers, and which of the cell's first `drawsSeen` draws a RAND() after it
 *  takes, read past an error the formula answers. The first draws are read now, before any test scripts RAND. */
export function nextDrawMeasure(drawsSeen: number): (formula: string) => [unknown, number] {
  const seen = String(answer(`=${Array.from({ length: drawsSeen }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);
  return (formula) => {
    const written = String(answer(`=ISERROR(${formula})&"${SEPARATOR}"&RAND()`));
    const draw = seen.indexOf(written.slice(written.lastIndexOf(SEPARATOR) + 1));
    assert.ok(draw >= 0, `the draw after ${formula} is among the first ${drawsSeen}`);
    return [answer(`=${formula}`), draw];
  };
}
