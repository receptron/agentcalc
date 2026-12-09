// A deciding argument read as nothing (null) is decided as a blank is: IF's and IFS's condition as
// FALSE, CHOOSE's index as 0, SWITCH's expression matching only another nothing, and IFERROR's and
// IFNA's value as nothing to keep. Rerun with BLANK_DECIDING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CHOICE_OUTCOMES, type Outcome, type ReadArgument } from "../../src/engine/choiceOutcome.ts";
import { isSpreadsheetErrorValue, spreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["BLANK_DECIDING_SEED"] ?? Date.now() % 1_000_000);
const RUNS = 2000;
const MOST_ARGUMENTS = 7;
const OTHERS: (CellValue | null)[] = [true, false, 0, 1, 2, 3, "a", "", "2", null, spreadsheetError("#N/A")];

/** The outcome of `name` over `values`, the first replaced by `first`. */
function outcomeWith(name: string, values: readonly (CellValue | null)[], first: CellValue | null): Outcome {
  const outcomeOf = CHOICE_OUTCOMES[name];
  assert.ok(outcomeOf, name);
  const read: ReadArgument = (at) => (at === 0 ? first : (values[at] ?? null));
  return outcomeOf(
    values.map((_, at) => `X${at}`),
    read,
  );
}

const generatedValues = (random: Random): (CellValue | null)[] =>
  Array.from({ length: 2 + Math.floor(random() * (MOST_ARGUMENTS - 1)) }, () => pick(random, OTHERS));

/** SWITCH's answer when its expression is nothing: the result of the first case that is nothing too,
 *  unless an error case comes first; else its default, else #N/A. */
function switchOnNothing(values: readonly (CellValue | null)[]): Outcome {
  const caseAts = Array.from({ length: Math.floor((values.length - 1) / 2) }, (_, index) => 1 + index * 2);
  const decidingAt = caseAts.find((at) => values[at] === null || isSpreadsheetErrorValue(values[at]));
  if (decidingAt !== undefined) {
    const value = values[decidingAt] ?? null;
    return value === null ? { at: decidingAt + 1 } : { value };
  }
  return values.length % 2 === 0 ? { at: values.length - 1 } : { value: spreadsheetError("#N/A") };
}

describe(`a deciding argument read as nothing (seed ${SEED})`, () => {
  const random = seededRandom(SEED);
  const cases = Array.from({ length: RUNS }, () => generatedValues(random));

  it("is FALSE to IF and IFS, and 0 to CHOOSE", () => {
    cases.forEach((values) => {
      const label = `seed ${SEED}: ${JSON.stringify(values)}`;
      assert.deepEqual(outcomeWith("IF", values, null), outcomeWith("IF", values, false), label);
      assert.deepEqual(outcomeWith("IFS", values, null), outcomeWith("IFS", values, false), label);
      assert.deepEqual(outcomeWith("CHOOSE", values, null), outcomeWith("CHOOSE", values, 0), label);
    });
  });

  it("matches only a case that is nothing too in SWITCH", () => {
    cases.forEach((values) => assert.deepEqual(outcomeWith("SWITCH", values, null), switchOnNothing(values), `seed ${SEED}: ${JSON.stringify(values)}`));
  });

  it("is nothing to keep for IFERROR and IFNA, which answer their fallback", () => {
    cases.forEach((values) => {
      assert.deepEqual(outcomeWith("IFERROR", values, null), { at: 1 });
      assert.deepEqual(outcomeWith("IFNA", values, null), { at: 1 });
    });
  });
});
