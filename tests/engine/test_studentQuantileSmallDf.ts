// Student's t quantile at a fractional ν, polished by one Newton step on a residual taken as a pair (#152). Checked
// against mpmath (tests/tools/generate_student_quantile_small_df_reference.py).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cappedStudentUpperQuantile, studentQuantile, studentUpperQuantile } from "../../src/engine/functions/distribution-math.ts";
import { nextAfter } from "../../src/engine/functions/double-double-math.ts";
import { logRateInLogT, measureExcess, POLISH_BELOW_DF, polishedStudentRoot } from "../../src/engine/functions/student-quantile-polish-math.ts";
import { studentCdfAboveMedianPair } from "../../src/engine/functions/student-cdf-pair-math.ts";

// The step is rounded once more than the root, so an answer is the reference or a neighbour.
const UNITS_ALLOWED = 1;
const ORDINARY_DF = 2.5;
const SMALL_DF = 0.001;
const ROOT_SAMPLE = 0.7;
// main's capped answer where the root is past the cap, the search's last point below it.
const MAIN_CAP_ANSWER = 8.988465674311572e307;

interface QuantileRow {
  df: number;
  q: number;
  t: number;
}
const isQuantileRow = (value: unknown): value is QuantileRow =>
  typeof value === "object" && value !== null && ["df", "q", "t"].every((key) => typeof Reflect.get(value, key) === "number");
const fixture: unknown = JSON.parse(readFileSync(new URL("./fixtures/student-quantile-small-df-reference.json", import.meta.url), "utf8"));
const rowsOf = (key: string): QuantileRow[] => {
  const rows: unknown = typeof fixture === "object" && fixture !== null ? Reflect.get(fixture, key) : undefined;
  return Array.isArray(rows) ? rows.filter(isQuantileRow) : [];
};
const ROWS = [...rowsOf("examples"), ...rowsOf("drawn")];

/** How many doubles apart a and b are, both positive and finite. */
function unitsApart(a: number, b: number): number {
  const [low, high] = a < b ? [a, b] : [b, a];
  const state = { at: low, count: 0 };
  while (state.at < high && state.count <= UNITS_ALLOWED) {
    state.at = nextAfter(state.at, Number.POSITIVE_INFINITY);
    state.count += 1;
  }
  return state.count;
}

describe("Student's t quantile at a fractional ν (#152)", () => {
  it("is mpmath's root, or a neighbour of it, at #152's examples and generated ν and q", () => {
    assert.ok(ROWS.length > 0);
    ROWS.forEach(({ df, q, t }) => {
      assert.ok(unitsApart(studentUpperQuantile(q, df), t) <= UNITS_ALLOWED, `ν ${df}, q ${q}: ${studentUpperQuantile(q, df)} against ${t}`);
      assert.ok(unitsApart(-studentQuantile(q, df), t) <= UNITS_ALLOWED, `ν ${df}, p ${q}`);
    });
  });

  it("keeps the search's root from a ν of 1 up", () => {
    [POLISH_BELOW_DF, ORDINARY_DF].forEach((df) => assert.equal(polishedStudentRoot(ROOT_SAMPLE, df, 0.3, true), ROOT_SAMPLE));
  });

  it("keeps a capped search at its cap where the root is past it", () => {
    const [q, df] = [1e-300, SMALL_DF];
    assert.equal(cappedStudentUpperQuantile(q, df), MAIN_CAP_ANSWER);
  });

  it("leaves 0, an infinite or a NaN root as it is", () => {
    [0, Number.POSITIVE_INFINITY, Number.NaN].forEach((t) => assert.ok(Object.is(polishedStudentRoot(t, SMALL_DF, 0.3, true), t)));
  });
});

describe("the polishing step's parts", () => {
  it("takes the excess of the tail or of the mass over its target from the pair", () => {
    const cdf = { hi: 0.75, lo: 2 ** -60 };
    assert.equal(measureExcess(cdf, 0.25, true), -(2 ** -60));
    assert.equal(measureExcess(cdf, 0.25, false), 2 ** -60);
  });

  it("gives ln(t·f(t)) where t² overflows, and agrees with the pair's slope at an ordinary t", () => {
    assert.ok(Number.isFinite(logRateInLogT(1e300, SMALL_DF)));
    const [t, df, h] = [3, ORDINARY_DF, 1e-6];
    const slope = (studentCdfAboveMedianPair(t * (1 + h), df).hi - studentCdfAboveMedianPair(t * (1 - h), df).hi) / (2 * h);
    assert.ok(Math.abs(slope / Math.exp(logRateInLogT(t, df)) - 1) < 1e-6);
  });
});
