// Recorded Excel answers checked case by case, with NOT_YET naming the cases the engine still answers
// differently, each with why: a listed case that starts matching fails, so the list can only shrink.

import { it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";

export interface NotYetSuite<T extends { id: string }> {
  cases: readonly T[];
  notYet: Readonly<Record<string, string>>;
  matches: (recorded: T) => boolean;
  /** The test's name for a case, given NOT_YET's reason for it if it has one. */
  title: (recorded: T, reason: string | undefined) => string;
  /** What a case that should match answers instead. */
  explain: (recorded: T) => string;
}

/** One test that the cases exist and NOT_YET names only them, then one test per case. */
export function itMatchesExcelUnlessNotYet<T extends { id: string }>(suite: NotYetSuite<T>): void {
  it("has the recorded cases, and every case NOT_YET names is one of them", () => {
    assert.ok(suite.cases.length > 0);
    const ids = new Set(suite.cases.map((recorded) => recorded.id));
    Object.keys(suite.notYet).forEach((id) => assert.ok(ids.has(id), id));
  });
  suite.cases.forEach((recorded) => {
    const reason = suite.notYet[recorded.id];
    it(suite.title(recorded, reason), () => {
      if (reason === undefined) assert.ok(suite.matches(recorded), suite.explain(recorded));
      else assert.ok(!suite.matches(recorded), `${recorded.id} now matches Excel: remove it from NOT_YET (${reason})`);
    });
  });
}

/** Whether an answer is the recorded one, a number within `tolerance`. */
export const sameWithin = (got: CellValue, expected: CellValue, tolerance: number): boolean =>
  typeof expected === "number" && typeof got === "number" ? Math.abs(got - expected) <= tolerance : got === expected;
