// AVERAGEA, MAXA, MINA, STDEVA, STDEVPA, VARA and VARPA given an array constant or a written empty
// text, against Excel's recorded answers (tests/engine/fixtures/a-family-arrays-excel.json): each
// recorded formula at its cell beside its setup cells.

import { describe, it } from "node:test";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("A functions over array constants, against Excel's recorded answers", () => {
  recordedCases("a-family-arrays-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});
