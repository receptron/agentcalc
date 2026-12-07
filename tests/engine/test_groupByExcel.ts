// GROUPBY and PIVOTBY against every answer Mac Excel 365 recorded for them in formulon's oracle
// (tests/engine/fixtures/groupby-pivotby-excel.json). NOT_YET lists the cases the engine still answers
// differently, each with why; it may only shrink — a listed case that starts matching fails here.

import { describe } from "node:test";
import { matchesExcel, RECORDED_CASES } from "./groupByRecorded.ts";
import { itMatchesExcelUnlessNotYet } from "./notYetCases.ts";

const NOT_YET: Record<string, string> = {
  groupby_correl_two_value_columns: "Excel's grand total CORREL is one unit off in the last place",
};

describe("GROUPBY and PIVOTBY against Excel's recorded answers", () => {
  itMatchesExcelUnlessNotYet({
    cases: RECORDED_CASES,
    notYet: NOT_YET,
    matches: matchesExcel,
    title: (recorded) => recorded.id,
    explain: (recorded) => recorded.formula,
  });
});
