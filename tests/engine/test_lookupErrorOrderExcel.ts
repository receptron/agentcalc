// VLOOKUP, HLOOKUP and MATCH given an error, a one-cell table or a written table in each place,
// against Excel's recorded answers (tests/engine/fixtures/lookup-error-order-excel.json).

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("VLOOKUP, HLOOKUP and MATCH reading their arguments in order, against Excel's recorded answers", () => {
  recordedCases("lookup-error-order-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
