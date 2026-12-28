// MATCH over an array of lookup values reads a match type held by a LET name, or calculated from a callback's
// parameter, as it reads the same match type written in place: one past -1 and 1 by its sign (#830).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { answer, spilledAnswer } from "./passedReferenceSheet.ts";
import { withScriptedDraws } from "./scriptedDraws.ts";

const MATCH_TYPES = ["2", "-2", "3", "1.5", "-1.5", "0.5", '"2"', "TRUE", '"x"', "NA()", "A1"];
const LOOKUPS: readonly [string, string][] = [
  ["{25}", "{10;20;30}"],
  ["{25;15}", "{10;20;30}"],
  ["{25}", "{30;20;10}"],
  ["{25,5}", "{30;20;10}"],
];
const SPILL = 2;

/** The block a formula spills from A13, enough for the lookups above. */
const spilled = (formula: string) => spilledAnswer(formula, SPILL, SPILL);

/** `MATCH(lookup,array,m)` with `m` held, calculated or handed in each way the issue names. */
const heldForms = (lookup: string, array: string, matchType: string): string[] => [
  `=LET(m,${matchType},MATCH(${lookup},${array},m))`,
  `=LET(m,${matchType},MATCH(${lookup},${array},(m)))`,
  `=LET(m,${matchType},n,m,MATCH(${lookup},${array},n))`,
  `=LAMBDA(m,MATCH(${lookup},${array},m))(${matchType})`,
];

describe("MATCH over an array of lookup values with a held match type", () => {
  it("answers the issue's rows as written inline", () => {
    assert.equal(answer("=LET(m,2,MATCH({25},{10;20;30},m))"), 2);
    assert.equal(answer("=LET(m,-2,MATCH({25},{30;20;10},m))"), 1);
    assert.equal(answer("=LET(m,2,MATCH({25},{10;20;30},m+0))"), 2);
    assert.equal(answer("=MAP({1},LAMBDA(z,MATCH({25},{10;20;30},2*z)))"), 2);
    assert.equal(answer("=LET(m,2,MATCH({25;15},{10;20;30},ABS(m)))"), 2);
  });

  it("answers as the match type written in place, for every held form", () => {
    LOOKUPS.forEach(([lookup, array]) =>
      MATCH_TYPES.forEach((matchType) => {
        const inline = spilled(`=MATCH(${lookup},${array},${matchType})`);
        heldForms(lookup, array, matchType).forEach((formula) => assert.deepEqual(spilled(formula), inline, formula));
      }),
    );
  });

  it("reads a match type calculated from a parameter as that calculation written in place", () => {
    // MAP's callback answers one value per element, so the lookup is a one-element array.
    [2, -2, 3, 1.5].forEach((value) =>
      ["{10;20;30}", "{30;20;10}"].forEach((array) =>
        assert.equal(answer(`=MAP({1},LAMBDA(z,MATCH({25},${array},${value}*z)))`), answer(`=MATCH({25},${array},${value})`), `${value} ${array}`),
      ),
    );
  });

  it("reads a callback's row, a table, as that table written in place", () => {
    assert.equal(answer("=BYROW({1},LAMBDA(r,MATCH({25},{10;20;30},2*r)))"), answer("=MATCH({25},{10;20;30},2*{1})"));
    assert.equal(answer("=LET(m,{2},MATCH({25},{10;20;30},m))"), answer("=MATCH({25},{10;20;30},{2})"));
  });

  it("draws a held drawing match type once", () => {
    const drawn = withScriptedDraws([0.6], () => answer("=LET(m,4*RAND(),MATCH({25},{10;20;30},m+0))"));
    assert.deepEqual(drawn, { answer: 2, draws: 1 });
  });
});
