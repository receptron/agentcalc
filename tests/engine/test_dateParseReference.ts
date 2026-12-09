// DATEPARSE against Python's datetime.strptime, cross-checked with pandas.to_datetime(format=...)
// (fixtures/date-parse-reference.json, from tests/tools/generate_date_parse_reference.py): generated
// formats and texts, half of them broken, each read or refused as strptime reads it. The reference
// applies the two rules DATEPARSE keeps from Excel: the two-digit year window and a time alone.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compileDatePattern, readWithPattern } from "../../src/engine/datePatternReading.ts";
import { referenceCases } from "./referenceFixture.ts";

// Half a microsecond, as a fraction of a day: strptime reads to the microsecond.
const TOLERANCE = 0.5 / 86_400_000_000;
// No drawn format leaves the year out, so the current year never decides an answer.
const ANY_YEAR = 2000;

interface ReferenceCase {
  format: string;
  strptime: string;
  text: string;
  serial: number | null;
}

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  typeof value === "object" &&
  value !== null &&
  typeof Reflect.get(value, "format") === "string" &&
  typeof Reflect.get(value, "text") === "string" &&
  (typeof Reflect.get(value, "serial") === "number" || Reflect.get(value, "serial") === null);

const cases = referenceCases("date-parse-reference.json", isReferenceCase);

describe("DATEPARSE against strptime and pandas", () => {
  it("reads every generated text strptime reads, to the microsecond, and refuses every one it refuses", () => {
    const wrong = cases.filter(({ format, text, serial }) => {
      const reader = compileDatePattern(format);
      const answer = reader === null ? null : readWithPattern(reader, text, ANY_YEAR);
      return serial === null || answer === null ? answer !== serial : Math.abs(answer - serial) > TOLERANCE;
    });
    assert.deepEqual(wrong.slice(0, 5), []);
  });

  it("covers readings and refusals alike", () => {
    assert.ok(cases.filter(({ serial }) => serial === null).length > cases.length / 4);
    assert.ok(cases.filter(({ serial }) => serial !== null).length > cases.length / 4);
  });
});
