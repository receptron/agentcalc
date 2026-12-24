// What the draw-counting suites share on passedReferenceSheet: the draw a trailing RAND() takes after a formula.

import assert from "node:assert/strict";
import { answer } from "./passedReferenceSheet.ts";

const SEPARATOR = "|";
const DRAWS_SEEN = 40;

/** `measured(formula)`: what `formula` (no `=`) answers, and the draw a RAND() after `wrap(formula)` takes, so the
 *  wrapper reads the formula past an error it answers. */
export function drawMeasure(wrap: (formula: string) => string): (formula: string) => [unknown, number] {
  const firstDraws = String(answer(`=${Array.from({ length: DRAWS_SEEN }, () => "RAND()").join(`&"${SEPARATOR}"&`)}`)).split(SEPARATOR);
  return (formula) => {
    const written = String(answer(`=${wrap(formula)}&"${SEPARATOR}"&RAND()`));
    const draw = firstDraws.indexOf(written.slice(written.lastIndexOf(SEPARATOR) + 1));
    assert.ok(draw >= 0, `the draw after ${formula} is among the first ${DRAWS_SEEN}`);
    return [answer(`=${formula}`), draw];
  };
}
