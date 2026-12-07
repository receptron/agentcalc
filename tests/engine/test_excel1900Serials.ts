// Serials 0 to 61 against Excel's recorded answers (tests/engine/fixtures/excel-1900-serials.json, from
// formulon's goldens): serial 0 is 1900-01-00, 60 is Excel's 1900-02-29 and 61 is 1900-03-01.
// NOT_YET lists the recorded cases the engine still answers differently, each with why; it may only shrink.

import { describe } from "node:test";
import { formulaValue } from "./formulaAnswers.ts";
import { itMatchesExcelUnlessNotYet, sameWithin } from "./notYetCases.ts";
import { hasRecordedFields } from "./recordedExcelCases.ts";
import { referenceCases } from "./referenceFixture.ts";

interface RecordedCase {
  id: string;
  formula: string;
  expect: string | number;
}

const isRecordedCase = (value: unknown): value is RecordedCase => hasRecordedFields(value, ["id", "formula", "expect"]);

const RECORDED_CASES = referenceCases("excel-1900-serials.json", isRecordedCase);

const NOT_YET: Record<string, string> = {};
const TOLERANCE = 1e-9;

describe("serials 0 to 61 against Excel's recorded answers", () => {
  itMatchesExcelUnlessNotYet({
    cases: RECORDED_CASES,
    notYet: NOT_YET,
    matches: (recorded) => sameWithin(formulaValue(recorded.formula), recorded.expect, TOLERANCE),
    title: (recorded, reason) => `${recorded.id}: ${recorded.formula}${reason ? " (not yet)" : ""}`,
    explain: (recorded) => `${recorded.formula} answers ${String(formulaValue(recorded.formula))}`,
  });
});
