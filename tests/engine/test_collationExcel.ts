// Text comparison against every collation answer Mac Excel 365 (ja-JP) recorded in formulon's oracle
// (tests/engine/fixtures/collation-excel.json): `=` and `<`, the lookups, COUNTIF and the D-functions,
// SWITCH, FILTER, UNIQUE, GROUPBY and the sorts, over kana, width, compatibility forms, accents, the
// long-vowel and iteration marks and kanji order.
// NOT_YET lists the cases the engine still answers differently, each with why; it may only shrink.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/index.ts";
import { itMatchesExcelUnlessNotYet, sameWithin } from "./notYetCases.ts";
import { answerInGrid, gridCases, type GridCase } from "./recordedExcelCases.ts";

const RECORDED_CASES = gridCases("collation-excel.json");

const TEXT_DIGIT = "Excel's setup cell holds the digit as text; a cell here holding a digit holds the number";

const NOT_YET: Record<string, string> = {
  colfn_countif_circled_1: TEXT_DIGIT,
  colfn_sumif_circled_1: TEXT_DIGIT,
  colfn_dcounta_circled_1: TEXT_DIGIT,
  colfn_x_dcounta_sup2_fwd_row1: TEXT_DIGIT,
};

const GRID_SIZE = 6;
const TOLERANCE = 1e-9;

/** The formula in A1 beside its setup cells. */
const answer = (recorded: GridCase): CellValue => answerInGrid(recorded.setup, recorded.formula, GRID_SIZE, { row: 0, col: 0 });

describe("text comparison against Excel's recorded answers", () => {
  itMatchesExcelUnlessNotYet({
    cases: RECORDED_CASES,
    notYet: NOT_YET,
    matches: (recorded) => sameWithin(answer(recorded), recorded.expect, TOLERANCE),
    title: (recorded) => recorded.id,
    explain: (recorded) => `${recorded.formula} ${JSON.stringify(recorded.setup)}: Excel ${String(recorded.expect)}, engine ${String(answer(recorded))}`,
  });
});

const lookup = (formula: string): CellValue => answer({ id: "escaped", formula, setup: {}, expect: "" });

describe("a lookup's pattern whose wildcards are all escaped", () => {
  it("is still read character by character, as the lookup's patterns are", () => {
    assert.equal(lookup('=XLOOKUP("~*ß",{"*ss";"*ß"},{1;2},0,2)'), 2);
    assert.equal(lookup('=IFERROR(MATCH("~?ß",{"?ss"},0),0)'), 0);
    assert.equal(lookup('=XLOOKUP("~*あ",{"*ア"},{1},0,2)'), 1);
  });
});
