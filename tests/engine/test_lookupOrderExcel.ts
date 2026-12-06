// Lookups against Excel's recorded answers (tests/engine/fixtures/lookup-order-excel.json): an error lookup
// value, XLOOKUP's if_not_found read only on a miss, Excel's binary searches over unsorted lists, the order
// across kinds, match mode 3, blank cells and logical values.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("Lookups against Excel's recorded answers", () => {
  recordedCases("lookup-order-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
