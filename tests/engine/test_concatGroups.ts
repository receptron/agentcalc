// The top-level bracketed groups beside a `&` are found in one pass (#519): each opens at a top-level `(` outside a
// literal and closes at the next top-level `)`, and many sibling groups cost time in proportion to their count.
// Rerun the generated check with CONCAT_GROUPS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { concatOperands, concatToSum, placesOf, topLevelGroups } from "../../src/engine/concatPrecedence.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const SEED = Number(process.env["CONCAT_GROUPS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 20_000;
const LONGEST = 24;
const PIECES = ["(", ")", "(", ")", "(1)", '"', "'", "&", "^", "+", "1", "a", ",", " ", "\\", "x("];
const SIBLINGS = 20_000;
// Copying the pieces once per group shows within the budget only past this many groups.
const TRANSLATED_SIBLINGS = 80_000;
// A one-pass reading takes well under this on a loaded machine; a scan per group takes many times more.
const BUDGET_MS = 5_000;

/** Each top-level `(` outside a literal with the first top-level `)` after it, as the groups are defined. */
function groupsByDefinition(expr: string): { open: number; close: number }[] {
  const places = placesOf(expr);
  const isTop = (index: number, char: string): boolean => places[index]?.depth === 0 && places[index]?.inLiteral === false && places[index]?.char === char;
  const opens = places.flatMap((_, index) => (isTop(index, "(") ? [index] : []));
  return opens.flatMap((open) => {
    const close = places.findIndex((_, index) => index > open && isTop(index, ")"));
    return close > 0 ? [{ open, close }] : [];
  });
}

describe(`topLevelGroups (seed ${SEED})`, () => {
  it("pairs each top-level opening bracket with the next top-level closing one, literals and unpaired brackets included", () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const expr = Array.from({ length: Math.floor(random() * LONGEST) }, () => pick(random, PIECES)).join("");
      assert.deepEqual(topLevelGroups(expr), groupsByDefinition(expr), `seed ${SEED}: ${JSON.stringify(expr)}`);
    });
  });

  it("reads thousands of sibling groups joined to text at once", () => {
    const started = performance.now();
    const powers = Array.from({ length: SIBLINGS }, () => "POWER(1,1)").join("+");
    assert.equal(topLevelGroups(`${powers}&2`).length, SIBLINGS);
    assert.deepEqual(concatOperands(`${powers}&2`), [powers, "2"]);
    const joined = Array.from({ length: SIBLINGS }, () => "(1&2)").join("+");
    assert.equal(concatOperands(`${joined}&3`).length, 2 + 2 * SIBLINGS);
    assert.ok(performance.now() - started < BUDGET_MS, `took ${Math.round(performance.now() - started)} ms`);
  });

  it("translates the inside of thousands of sibling groups at once, each as it is translated alone", () => {
    const started = performance.now();
    const joined = Array.from({ length: TRANSLATED_SIBLINGS }, () => "(1&2)").join("+");
    assert.equal(concatToSum(joined), Array.from({ length: TRANSLATED_SIBLINGS }, () => `(${concatToSum("1&2")})`).join("+"));
    assert.ok(performance.now() - started < BUDGET_MS, `took ${Math.round(performance.now() - started)} ms`);
  });
});
