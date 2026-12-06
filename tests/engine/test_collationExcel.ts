// Text comparison against every collation answer Mac Excel 365 (ja-JP) recorded in formulon's oracle
// (tests/engine/fixtures/collation-excel.json): `=` and `<`, the lookups, COUNTIF and the D-functions,
// SWITCH, FILTER, UNIQUE, GROUPBY and the sorts, over kana, width, compatibility forms, accents, the
// long-vowel and iteration marks and kanji order.
// NOT_YET lists the cases the engine still answers differently, each with why; it may only shrink.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SpreadsheetEngine, type CellValue } from "../../src/engine/index.ts";

interface RecordedCase {
  id: string;
  formula: string;
  setup: Record<string, string | number>;
  expect: string | number | boolean;
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "formula" in value && "setup" in value && "expect" in value;

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/collation-excel.json", import.meta.url), "utf8"));
const RECORDED_CASES: RecordedCase[] =
  typeof parsed === "object" && parsed !== null && "cases" in parsed && Array.isArray(parsed.cases) ? parsed.cases.filter(isRecordedCase) : [];

const TEXT_DIGIT = "Excel's setup cell holds the digit as text; a cell here holding a digit holds the number";

const NOT_YET: Record<string, string> = {
  colfn_countif_circled_1: TEXT_DIGIT,
  colfn_sumif_circled_1: TEXT_DIGIT,
  colfn_dcounta_circled_1: TEXT_DIGIT,
  colfn_x_dcounta_sup2_fwd_row1: TEXT_DIGIT,
};

const GRID_SIZE = 6;
const TOLERANCE = 1e-9;

const columnIndex = (letters: string): number => [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** The formula in A1 beside its setup cells. */
function answer(recorded: RecordedCase): CellValue {
  const data = Array.from({ length: GRID_SIZE }, () => Array.from({ length: GRID_SIZE }, (): { v: string | number } => ({ v: "" })));
  Object.entries(recorded.setup).forEach(([address, value]) => {
    const match = /^([A-Z]+)(\d+)$/.exec(address);
    const cell = match?.[1] && match[2] ? data[Number(match[2]) - 1]?.[columnIndex(match[1])] : undefined;
    if (cell) cell.v = value;
  });
  const first = data[0]?.[0];
  if (first) first.v = recorded.formula;
  return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[0]?.[0] ?? null;
}

const matchesExcel = (recorded: RecordedCase): boolean => {
  const got = answer(recorded);
  return typeof recorded.expect === "number" && typeof got === "number" ? Math.abs(got - recorded.expect) <= TOLERANCE : got === recorded.expect;
};

describe("text comparison against Excel's recorded answers", () => {
  it("has the recorded cases, and every case NOT_YET names is one of them", () => {
    assert.ok(RECORDED_CASES.length > 0);
    const ids = new Set(RECORDED_CASES.map((recorded) => recorded.id));
    Object.keys(NOT_YET).forEach((id) => assert.ok(ids.has(id), id));
  });
  RECORDED_CASES.forEach((recorded) => {
    const reason = NOT_YET[recorded.id];
    it(recorded.id, () => {
      if (reason === undefined)
        assert.ok(
          matchesExcel(recorded),
          `${recorded.formula} ${JSON.stringify(recorded.setup)}: Excel ${String(recorded.expect)}, engine ${String(answer(recorded))}`,
        );
      else assert.ok(!matchesExcel(recorded), `${recorded.id} now matches Excel: remove it from NOT_YET (${reason})`);
    });
  });
});

describe("a lookup's pattern whose wildcards are all escaped", () => {
  const lookup = (formula: string): CellValue => answer({ id: "escaped", formula, setup: {}, expect: "" });

  it("is still read character by character, as the lookup's patterns are", () => {
    assert.equal(lookup('=XLOOKUP("~*ß",{"*ss";"*ß"},{1;2},0,2)'), 2);
    assert.equal(lookup('=IFERROR(MATCH("~?ß",{"?ss"},0),0)'), 0);
    assert.equal(lookup('=XLOOKUP("~*あ",{"*ア"},{1},0,2)'), 1);
  });
});
