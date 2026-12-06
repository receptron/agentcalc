// An argument written empty in a listed place of a built-in function reads as the value written
// there: `=DAYS(,5)` as `=DAYS(0,5)`, `=TEXTJOIN(",",,…)` as `=TEXTJOIN(",",TRUE,…)`. Expected answers
// are Excel's, as formulon recorded them (tests/engine/fixtures/empty-scalar-argument-excel.json).
// The generated check writes empties into random calls; rerun one seed with EMPTY_SCALAR_SEED=<seed>.
// NOT_YET lists the recorded cases the engine still answers differently, each with why; it may only shrink.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyArgumentsAsRead } from "../../src/engine/emptyArgumentRefusal.ts";
import { SpreadsheetEngine, type CellValue } from "../../src/engine/index.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

describe("emptyArgumentsAsRead", () => {
  it("writes the value a listed place reads an empty argument as", () => {
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["", "5"]), ["0", "5"]);
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["5", " "]), ["5", "0"]);
    assert.deepEqual(emptyArgumentsAsRead("T.DIST", ["", "", ""]), ["0", "0", "FALSE"]);
    assert.deepEqual(emptyArgumentsAsRead("TEXTJOIN", ['","', "", '"a"']), ['","', "TRUE", '"a"']);
    assert.deepEqual(emptyArgumentsAsRead("TEXTSPLIT", ['"a,b"', ""]), ['"a,b"', '""']);
  });

  it("leaves an argument written out, an unlisted place, an unlisted function and no arguments alone", () => {
    assert.deepEqual(emptyArgumentsAsRead("DAYS", ["1", "5"]), ["1", "5"]);
    assert.deepEqual(emptyArgumentsAsRead("DAYS360", ["1", "", ""]), ["1", "", ""]);
    assert.deepEqual(emptyArgumentsAsRead("TEXTJOIN", ['","', "TRUE", "", '"b"']), ['","', "TRUE", "", '"b"']);
    assert.deepEqual(emptyArgumentsAsRead("POWER", ["2", ""]), ["2", ""]);
    assert.deepEqual(emptyArgumentsAsRead("days", ["", "5"]), ["", "5"]);
    assert.deepEqual(emptyArgumentsAsRead("DAYS", []), []);
  });
});

// Each listed place, written empty and written with the value it reads as.
const BOTH_WAYS: readonly (readonly [string, string])[] = [
  ["=DAYS(,5)", "=DAYS(0,5)"],
  ["=DAYS(5,)", "=DAYS(5,0)"],
  ["=DAYS360(,40)", "=DAYS360(0,40)"],
  ['=DATEDIF(,5,"d")', '=DATEDIF(0,5,"d")'],
  ['=DATEDIF(1,,"d")', '=DATEDIF(1,0,"d")'],
  ["=WEEKDAY(,1)", "=WEEKDAY(0,1)"],
  ["=WEEKDAY(10,)", "=WEEKDAY(10,0)"],
  ["=RANK(,{0;1;2},1)", "=RANK(0,{0;1;2},1)"],
  ["=LARGE({10;20;30},)", "=LARGE({10;20;30},0)"],
  ["=QUARTILE({3,4,6,7},)", "=QUARTILE({3,4,6,7},0)"],
  ["=TRIMMEAN({3,4,6,7},)", "=TRIMMEAN({3,4,6,7},0)"],
  ["=BINOM.INV(10,,0.5)", "=BINOM.INV(10,0,0.5)"],
  ["=T.DIST(,5,)", "=T.DIST(0,5,FALSE)"],
  ["=T.DIST(1,,TRUE)", "=T.DIST(1,0,TRUE)"],
  ['=TEXTJOIN("-",,"a","","b")', '=TEXTJOIN("-",TRUE,"a","","b")'],
  ['=TEXTSPLIT("a,b",)', '=TEXTSPLIT("a,b","")'],
];

describe("an empty argument in a listed place", () => {
  BOTH_WAYS.forEach(([empty, written]) => {
    it(`${empty} answers as ${written}`, () => assert.deepEqual(formulaValue(empty), formulaValue(written)));
  });

  it("answers its value, not the place's default, nor too few arguments", () => {
    assert.equal(formulaValue("=WEEKDAY(10,)"), "#NUM!");
    assert.equal(formulaValue("=WEEKDAY(10)"), 3);
    assert.equal(formulaValue("=DAYS(5,)"), 5);
    assert.equal(formulaValue("=N(DAYS(,5))"), -5);
  });
});

const baseSeed = Number(process.env.EMPTY_SCALAR_SEED ?? Date.now() % 1_000_000);
const GENERATED_CASES = 300;
const EMPTY_CHANCE = 0.4;
// Calls of every listed function written in full; any of their places may be written empty.
const CALLS: readonly (readonly [string, readonly string[]])[] = [
  ["DAYS", ["45000", "44000"]],
  ["DAYS360", ["40", "400", "TRUE"]],
  ["DATEDIF", ["1", "400", '"m"']],
  ["WEEKDAY", ["45000", "2"]],
  ["RANK", ["2", "{0;1;2;3}", "1"]],
  ["LARGE", ["{10;20;30}", "2"]],
  ["QUARTILE", ["{3,4,6,7}", "3"]],
  ["TRIMMEAN", ["{3,4,6,7}", "0.5"]],
  ["BINOM.INV", ["10", "0.3", "0.5"]],
  ["T.DIST", ["1", "5", "TRUE"]],
  ["TEXTJOIN", ['"-"', "FALSE", '"a"', '""', '"b"']],
  ["TEXTSPLIT", ['"a,b;c"', '","', '";"']],
];

describe(`an empty argument written into a listed call (seed ${baseSeed})`, () => {
  it("answers as the call with each listed place's value written there", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: GENERATED_CASES }).forEach(() => {
      const [name, full] = pick(random, CALLS);
      const args = full.map((arg) => (random() < EMPTY_CHANCE ? "" : arg));
      const written = emptyArgumentsAsRead(name, args);
      const formula = `=${name}(${args.join(",")})`;
      assert.deepEqual(formulaValue(formula), formulaValue(`=${name}(${written.join(",")})`), `seed ${baseSeed}: ${formula}`);
    });
  });
});

interface RecordedCase {
  id: string;
  formula: string;
  setup: Record<string, string | number>;
  expect: string | number | boolean;
}

const isRecordedCase = (value: unknown): value is RecordedCase =>
  typeof value === "object" && value !== null && "id" in value && "formula" in value && "setup" in value && "expect" in value;

const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/empty-scalar-argument-excel.json", import.meta.url), "utf8"));
const RECORDED_CASES: RecordedCase[] =
  typeof parsed === "object" && parsed !== null && "cases" in parsed && Array.isArray(parsed.cases) ? parsed.cases.filter(isRecordedCase) : [];

const SERIAL_ZERO = "DAYS360 reads serial 0 as January 0, 1900; Excel as December 31, 1899 (=DAYS360(0.9999999,31) is 30)";
const ZERO_PROBABILITY = "BINOM.INV answers 0 for a probability of 0; Excel #NUM! (=BINOM.INV(10,0,0.8) is recorded #NUM!)";
const NOT_YET: Record<string, string> = {
  days360_omit: SERIAL_ZERO,
  atp_days360_omit: SERIAL_ZERO,
  binominv_p_omit: ZERO_PROBABILITY,
  binom_inv_probability_omitted_is_num: ZERO_PROBABILITY,
  t_dist_all_omitted_is_div0: "T.DIST answers #NUM! for 0 degrees of freedom uncumulated; Excel #DIV/0! (=T.DIST(1,0,FALSE))",
};

const GRID_SIZE = 6;
const FORMULA_ROW = GRID_SIZE - 1;
const FORMULA_COLUMN = GRID_SIZE - 1;
const TOLERANCE = 1e-9;

const columnIndex = (letters: string): number => [...letters].reduce((index, letter) => index * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** The formula in the grid's last cell beside its setup cells. */
function answer(recorded: RecordedCase): CellValue {
  const data = Array.from({ length: GRID_SIZE }, () => Array.from({ length: GRID_SIZE }, (): { v: string | number } => ({ v: "" })));
  Object.entries(recorded.setup).forEach(([address, value]) => {
    const match = /^([A-Z]+)(\d+)$/.exec(address);
    const cell = match?.[1] && match[2] ? data[Number(match[2]) - 1]?.[columnIndex(match[1])] : undefined;
    if (cell) cell.v = value;
  });
  const formulaCell = data[FORMULA_ROW]?.[FORMULA_COLUMN];
  if (formulaCell) formulaCell.v = recorded.formula;
  return new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }])[0]?.data[FORMULA_ROW]?.[FORMULA_COLUMN] ?? null;
}

const matchesExcel = (recorded: RecordedCase): boolean => {
  const got = answer(recorded);
  return typeof recorded.expect === "number" && typeof got === "number" ? Math.abs(got - recorded.expect) <= TOLERANCE : got === recorded.expect;
};

describe("an empty argument against Excel's recorded answers", () => {
  it("has the recorded cases, and every case NOT_YET names is one of them", () => {
    assert.ok(RECORDED_CASES.length > 0);
    const ids = new Set(RECORDED_CASES.map((recorded) => recorded.id));
    Object.keys(NOT_YET).forEach((id) => assert.ok(ids.has(id), id));
  });

  RECORDED_CASES.forEach((recorded) => {
    const reason = NOT_YET[recorded.id];
    it(`${recorded.id}: ${recorded.formula}${reason ? " (not yet)" : ""}`, () => {
      assert.equal(matchesExcel(recorded), reason === undefined, reason ?? `${recorded.formula} answers ${String(answer(recorded))}`);
    });
  });
});
