// TEXT of a negative that rounds to zero against Excel's saved answers (tests/engine/fixtures/text-rounded-zero-minus-excel.json):
// no minus where the written digits are all zero, the minus kept where a digit is not, and a negative section's own text.

import { describeRecordedCases } from "./recordedExcelCases.ts";

describeRecordedCases("TEXT of a negative rounding to zero against Excel's saved answers", "text-rounded-zero-minus-excel.json");
