// pandasDurationNanoseconds against pandas' own reading of the texts tests/tools/generate_duration_reference.py
// drew: whether each is a rolling window's duration, and its length in nanoseconds, exactly.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pandasDurationNanoseconds } from "../../src/engine/functions/pandas-duration.ts";
import { pandasReference } from "./pandasReference.ts";

interface DurationCase {
  text: string;
  nanoseconds: string | null;
}

const isDurationCase = (value: unknown): value is DurationCase =>
  typeof value === "object" &&
  value !== null &&
  "text" in value &&
  typeof value.text === "string" &&
  "nanoseconds" in value &&
  (value.nanoseconds === null || typeof value.nanoseconds === "string");

const reference = pandasReference("duration-reference.json", isDurationCase);

const answerOf = (text: string): string | null => pandasDurationNanoseconds(text)?.toString() ?? null;

describe(`durations as pandas reads them (seed ${reference.seed})`, () => {
  it("reads every drawn text as pandas does, durations and refusals alike", () => {
    assert.ok(reference.cases.some((each) => each.nanoseconds !== null));
    assert.ok(reference.cases.some((each) => each.nanoseconds === null));
    const differing = reference.cases.filter((each) => answerOf(each.text) !== each.nanoseconds);
    assert.deepEqual(differing.slice(0, 5), []);
  });

  it("follows pandas on the cases that shaped the reader", () => {
    const cases: [string, bigint | null][] = [
      ["D", 86_400_000_000_000n],
      ["D1h", 90_000_000_000_000n],
      ["1D 1h", 90_000_000_000_000n],
      ["1.5h", 5_400_000_000_000n],
      ["90MIN", 5_400_000_000_000n],
      ["9223372036854.774ms", 9_223_372_036_854_774_000n],
      ["Dh", null],
      ["1Dh", null],
      [".5ns", null],
      ["1H", null],
      ["1MS", null],
      ["9223372036854.775ms", null],
      ["106752D", null],
      ["", null],
      ["9223372036854775807ns", null],
      ["4611686018427387904ns4611686018427387904ns", null],
    ];
    cases.forEach(([text, nanoseconds]) => assert.equal(pandasDurationNanoseconds(text), nanoseconds, text));
  });
});
