// The two-argument engineering functions and RANDBETWEEN take their second argument's failure ahead of the
// first's: the pure rules, Excel's recorded answers (tests/engine/fixtures/engineering-second-argument-first-excel.json),
// and a generated property. Generated cases print their seed; rerun one with SECOND_FIRST_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { secondFailureFirst } from "../../src/engine/functions/engineeringArguments.ts";
import { placesWidth } from "../../src/engine/functions/engineering-math.ts";
import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { valuesOf } from "./formulaColumns.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("secondFailureFirst", () => {
  it("answers both values in argument order when neither fails", () => {
    assert.deepEqual(secondFailureFirst(1, "a"), [1, "a"]);
    assert.deepEqual(secondFailureFirst(0, null), [0, null]);
  });

  it("answers the second's failure ahead of the first's", () => {
    assert.equal(secondFailureFirst(DIV_ZERO_ERROR, NUM_ERROR), NUM_ERROR);
    assert.equal(secondFailureFirst(VALUE_ERROR, NA_ERROR), NA_ERROR);
    assert.equal(secondFailureFirst(1, NA_ERROR), NA_ERROR);
  });

  it("answers the first's failure when the second does not fail", () => {
    assert.equal(secondFailureFirst(DIV_ZERO_ERROR, 4), DIV_ZERO_ERROR);
    assert.equal(secondFailureFirst(VALUE_ERROR, null), VALUE_ERROR);
  });
});

describe("placesWidth", () => {
  it("is the truncated width from 1 to 10, and null when places is left out", () => {
    assert.equal(placesWidth(null), null);
    [
      [1, 1],
      [10, 10],
      [4.9, 4],
      [10.99, 10],
      [1.5, 1],
    ].forEach(([places = 0, width]) => assert.equal(placesWidth(places), width, String(places)));
  });

  it("is #NUM! below 1 or above 10", () => {
    [0, 0.99, -1, -0.5, 11, 1e20, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY].forEach((places) =>
      assert.equal(placesWidth(places), NUM_ERROR, String(places)),
    );
  });
});

describe("two failing arguments of an engineering function, against Excel's recorded answers", () => {
  recordedCases("engineering-second-argument-first-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

/** Column A: failing values (#N/A, #DIV/0!, #NUM!, text). */
const FAILING_CELLS = ["=NA()", "=1/0", "=SQRT(-1)", "x"];
// No logicals: they are refused ahead of the call, in argument order up to the first error (toolpakLogicalRefusal.ts).
const FAILING_FIRSTS = ["A1", "A2", "A3", "A4", "NA()", "1/0", '"x"'];
const FAILING_SECONDS = ["A1", "A3", "A4", "SQRT(-1)", '"x"'];
const FAILING_PLACES = [...FAILING_SECONDS, "0", "11", "-1"];

/** Each function's valid arguments and the failing second arguments it may be given. */
const CALLS: Readonly<Record<string, readonly [string, string, readonly string[]]>> = {
  DEC2BIN: ["10", "8", FAILING_PLACES],
  DEC2OCT: ["10", "8", FAILING_PLACES],
  DEC2HEX: ["10", "8", FAILING_PLACES],
  BIN2HEX: ['"1010"', "8", FAILING_PLACES],
  BIN2OCT: ['"1010"', "8", FAILING_PLACES],
  HEX2BIN: ['"F"', "8", FAILING_PLACES],
  HEX2OCT: ['"F"', "8", FAILING_PLACES],
  OCT2BIN: ['"17"', "8", FAILING_PLACES],
  OCT2HEX: ['"17"', "8", FAILING_PLACES],
  GESTEP: ["5", "4", FAILING_SECONDS],
  DELTA: ["5", "5", FAILING_SECONDS],
  RANDBETWEEN: ["1", "9", FAILING_SECONDS],
};

const CASES = 200;
const baseSeed = Number(process.env["SECOND_FIRST_SEED"] ?? Date.now() % 1_000_000);

describe("both arguments of a two-argument engineering function failing", () => {
  it(`answer as the second alone failing does (seed ${baseSeed})`, () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const name = pick(random, Object.keys(CALLS));
      const [validFirst, , failingSeconds] = CALLS[name] ?? ["", "", []];
      const second = pick(random, failingSeconds);
      const both = `=${name}(${pick(random, FAILING_FIRSTS)},${second})`;
      const secondAlone = `=${name}(${validFirst},${second})`;
      const [bothAnswer, secondAnswer] = valuesOf([both, secondAlone], [FAILING_CELLS]);
      assert.match(String(secondAnswer), /^#/, `${secondAlone} (seed ${baseSeed})`);
      assert.equal(bothAnswer, secondAnswer, `${both} (seed ${baseSeed})`);
    });
  });
});
