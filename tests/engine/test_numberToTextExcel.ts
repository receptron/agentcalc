// A number turned into text by &, VALUETOTEXT and the text functions against Excel's recorded answers
// (tests/engine/fixtures/number-to-text-excel.json): decimal form within 20 characters, 14 digits past E±99.

import { describe, it } from "node:test";
import { expectAll } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("a number as text against Excel's recorded answers", () => {
  recordedCases("number-to-text-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });

  it('number_text_digits value_of_rounded_max_rejected: =VALUE(9.99999999999999E+307&"") is #VALUE!, the text being 1E+308', () => {
    expectAll([['=VALUE(9.99999999999999E+307&"")', "#VALUE!"]]);
  });
});
