// GROUPBY and PIVOTBY against every answer Mac Excel 365 recorded for them in formulon's oracle
// (tests/engine/fixtures/groupby-pivotby-excel.json). NOT_YET lists the cases the engine still answers
// differently, each with why; it may only shrink — a listed case that starts matching fails here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { matchesExcel, RECORDED_CASES } from "./groupByRecorded.ts";

const NOT_YET: Record<string, string> = {
  groupby_correl_two_value_columns: "Excel's grand total CORREL is one unit off in the last place",
};

describe("GROUPBY and PIVOTBY against Excel's recorded answers", () => {
  it("has the recorded cases, and every case NOT_YET names is one of them", () => {
    assert.ok(RECORDED_CASES.length > 0);
    const ids = new Set(RECORDED_CASES.map((recorded) => recorded.id));
    Object.keys(NOT_YET).forEach((id) => assert.ok(ids.has(id), id));
  });
  RECORDED_CASES.forEach((recorded) => {
    const reason = NOT_YET[recorded.id];
    it(recorded.id, () => {
      if (reason === undefined) assert.ok(matchesExcel(recorded), recorded.formula);
      else assert.ok(!matchesExcel(recorded), `${recorded.id} now matches Excel: remove it from NOT_YET (${reason})`);
    });
  });
});
