// The chain rewrites `withSheetedChainsWritten` writes: each one no other holds, in order, checked over generated sets.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { outermostOf } from "../../src/engine/rangeOperandBrackets.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["OUTERMOST_SEED"] ?? Date.now() % 100000);
const TRIALS = 5000;
const MOST_REWRITES = 7;
const TOKENS = 12;
const LONGEST = 6;

interface Rewrite {
  readonly first: number;
  readonly last: number;
  readonly text: string;
}

const holds = (outer: Rewrite, inner: Rewrite): boolean => outer !== inner && outer.first <= inner.first && inner.last <= outer.last;

const rewritesOf = (random: Random): Rewrite[] =>
  Array.from({ length: Math.floor(random() * MOST_REWRITES) }, (_, at) => {
    const first = Math.floor(random() * TOKENS);
    return { first, last: first + Math.floor(random() * LONGEST), text: `r${at}` };
  });

describe("outermostOf", () => {
  it("keeps exactly the rewrites no other holds, ordered by first token (generated)", () => {
    const random = seededRandom(SEED);
    Array.from({ length: TRIALS }).forEach(() => {
      const rewrites = rewritesOf(random);
      const expected = rewrites.filter((rewrite) => !rewrites.some((other) => holds(other, rewrite))).toSorted((left, right) => left.first - right.first);
      assert.deepEqual(outermostOf(rewrites), expected, `${JSON.stringify(rewrites)} (OUTERMOST_SEED=${SEED})`);
    });
  });

  it("drops both of two rewrites of one extent, and what they hold", () => {
    const twins = [
      { first: 0, last: 4, text: "a" },
      { first: 0, last: 4, text: "b" },
      { first: 1, last: 2, text: "c" },
      { first: 6, last: 7, text: "d" },
    ];
    assert.deepEqual(outermostOf(twins), [{ first: 6, last: 7, text: "d" }]);
    assert.deepEqual(outermostOf([]), []);
  });
});
