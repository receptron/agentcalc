// COMBIN, COMBINA, PERMUT and PERMUTATIONA domains against Excel's recorded answers
// (tests/engine/fixtures/combinatoric-domains-excel.json). The generated check: a count Excel does not
// hold as a 32-bit integer is #NUM! in all four, and one just below it is read. Rerun with COUNT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { combinations, combinationsWithRepetition, permutations } from "../../src/engine/functions/integer-math.ts";
import { permutationsWithRepetition } from "../../src/engine/functions/gamma-range-math.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { seededRandom } from "./seededRandom.ts";

describe("combinatoric domains, against Excel's recorded answers", () => {
  recordedCases("combinatoric-domains-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const FIRST_UNCOUNTED = 2 ** 31 - 1;
const SPAN = 1e6;
const CHOSEN_TOP = 3;
const baseSeed = Number(process.env.COUNT_SEED ?? Date.now() % 1_000_000);
const COUNTS = [combinations, permutations, combinationsWithRepetition, permutationsWithRepetition];

describe(`the 32-bit count (seed ${baseSeed})`, () => {
  it("refuses a count at 2^31−1 exactly, and reads the one below it", () => {
    COUNTS.forEach((count) => assert.equal(String(count(FIRST_UNCOUNTED, 0)), "#NUM!", count.name));
    [combinations, permutations, permutationsWithRepetition].forEach((count) => assert.equal(count(FIRST_UNCOUNTED - 1, 0), 1, count.name));
  });

  it("refuses a count past 2^31−1, and reads one below", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: 200 }).forEach(() => {
      const [past, chosen] = [FIRST_UNCOUNTED + random() * SPAN * (random() < 0.5 ? 1 : SPAN), Math.floor(random() * CHOSEN_TOP)];
      COUNTS.forEach((count) => assert.equal(String(count(past, chosen)), "#NUM!", `seed ${baseSeed}: ${count.name}(${past}, ${chosen})`));
      const below = FIRST_UNCOUNTED - 1 - Math.floor(random() * SPAN);
      [combinations, permutations, permutationsWithRepetition].forEach((count) =>
        assert.equal(count(below, 0), 1, `seed ${baseSeed}: ${count.name}(${below}, 0)`),
      );
    });
  });
});
