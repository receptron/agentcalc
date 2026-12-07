// Complex numbers against Excel's recorded answers (tests/engine/fixtures/complex-numbers-excel.json):
// a blank cell given to IMSUM/IMPRODUCT, the parts of complex text, the errors for mixed suffixes,
// an IMPRODUCT that overflows and a union, and the limits on the squared modulus and the circular part.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("complex numbers, against Excel's recorded answers", () => {
  recordedCases("complex-numbers-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
