// REGEXREPLACE replacement tokens and REGEXEXTRACT return_mode 1, against Excel's recorded answers
// (tests/engine/fixtures/regex-replacement-excel.json): each recorded formula alone in a sheet.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";

type Written = string | number | boolean;

interface RecordedCase {
  id: string;
  file: string;
  formula: string;
  expect: Written | Written[][];
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "file" in value && "formula" in value && "expect" in value;

const RECORDED_CASES = referenceCases("regex-replacement-excel.json", isRecordedCase);

describe("REGEXREPLACE replacement tokens and REGEXEXTRACT return_mode 1, against Excel's recorded answers", () => {
  RECORDED_CASES.forEach(({ id, file, formula, expect }) => {
    it(`${file} ${id}: ${formula}`, () => {
      if (Array.isArray(expect)) assert.deepEqual(spilledBeside(formula, [[""]]), expect);
      else assert.equal(formulaValue(formula), expect);
    });
  });
});
