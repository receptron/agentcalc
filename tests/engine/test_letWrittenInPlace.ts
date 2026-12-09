// LET written in place: each name's value written into the calculation, stopping at the first value
// that cannot be written. Generated; rerun with LET_IN_PLACE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { letWrittenInPlace } from "../../src/engine/unionCalls.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const NAMES = ["a", "b", "c", "d", "e"];
const UNWRITABLE = "BAD";
const MAX_DIGIT = 9;
const CASES = 500;
const NEVER_A_TABLE = { mayAnswerTable: (): boolean => false };

/** What each value evaluates to (a number; NaN for one that cannot be written), logging the order. */
const loggingEvaluate =
  (log: string[]) =>
  (text: string): number => {
    log.push(text);
    return Number(text);
  };

interface LetCase {
  values: string[];
  text: string;
}

function generatedLet(random: Random): LetCase {
  const count = 1 + Math.floor(random() * NAMES.length);
  const unwritableAt = random() < 0.5 ? Math.floor(random() * count) : -1;
  const values = Array.from({ length: count }, (_, index) => (index === unwritableAt ? UNWRITABLE : String(1 + Math.floor(random() * MAX_DIGIT))));
  const names = NAMES.slice(0, count);
  const pairs = names.flatMap((name, index) => [name, values[index] ?? ""]);
  return { values, text: `LET(${[...pairs, names.join("+")].join(",")})` };
}

const baseSeed = Number(process.env["LET_IN_PLACE_SEED"] ?? Date.now() % 1_000_000);

describe(`letWrittenInPlace (seed ${baseSeed})`, () => {
  it("writes every value in, or stops at the first one it cannot write without evaluating the rest", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const { values, text } = generatedLet(random);
      const log: string[] = [];
      const answer = letWrittenInPlace(text, loggingEvaluate(log), NEVER_A_TABLE);
      const stop = values.indexOf(UNWRITABLE);
      const context = `seed ${baseSeed}: ${text}`;
      assert.deepEqual(log, stop === -1 ? values : values.slice(0, stop + 1), context);
      assert.equal(answer, stop === -1 ? values.map((value) => `(${value})`).join("+") : null, context);
    });
  });
});
