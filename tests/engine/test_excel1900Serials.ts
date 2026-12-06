// Serials 0 to 61 against Excel's recorded answers (tests/engine/fixtures/excel-1900-serials.json, from
// formulon's goldens): serial 0 is 1900-01-00, 60 is Excel's 1900-02-29 and 61 is 1900-03-01.
// NOT_YET lists the recorded cases the engine still answers differently, each with why; it may only shrink.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { formulaValue } from "./formulaAnswers.ts";

interface RecordedCase {
  id: string;
  formula: string;
  expect: string | number;
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "formula" in value && "expect" in value;

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/excel-1900-serials.json", import.meta.url), "utf8"));
const RECORDED_CASES: RecordedCase[] =
  typeof parsed === "object" && parsed !== null && "cases" in parsed && Array.isArray(parsed.cases) ? parsed.cases.filter(isRecordedCase) : [];

const MD_RULE = 'DATEDIF "MD" counts from the start moved on by whole months; Excel subtracts the days of the month before the end, for every year';
const NOT_YET: Record<string, string> = {
  datedif_md_1900_jan31_mar1: MD_RULE,
  datedif_md_1900_jan30_mar1: MD_RULE,
  datedif_md_1900_jan31_mar2: MD_RULE,
};
const TOLERANCE = 1e-9;

const matchesExcel = (recorded: RecordedCase): boolean => {
  const got = formulaValue(recorded.formula);
  return typeof recorded.expect === "number" && typeof got === "number" ? Math.abs(got - recorded.expect) <= TOLERANCE : got === recorded.expect;
};

describe("serials 0 to 61 against Excel's recorded answers", () => {
  it("has the recorded cases, and every case NOT_YET names is one of them", () => {
    assert.ok(RECORDED_CASES.length > 0);
    const ids = new Set(RECORDED_CASES.map((recorded) => recorded.id));
    Object.keys(NOT_YET).forEach((id) => assert.ok(ids.has(id), id));
  });

  RECORDED_CASES.forEach((recorded) => {
    const reason = NOT_YET[recorded.id];
    it(`${recorded.id}: ${recorded.formula}${reason ? " (not yet)" : ""}`, () => {
      assert.equal(matchesExcel(recorded), reason === undefined, reason ?? `${recorded.formula} answers ${String(formulaValue(recorded.formula))}`);
    });
  });
});
