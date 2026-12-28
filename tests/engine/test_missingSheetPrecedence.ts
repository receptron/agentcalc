// A direct reference to a missing sheet is the call's #REF! even when an earlier argument's error ends the call
// before it reads the reference (#112). Rerun the generated check with MISSING_SHEET_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { isFormulaError, propagatedError, type FormulaError } from "../../src/engine/formulaError.ts";
import { missingSheetBehindError, refuseMissingSheetBehind } from "../../src/engine/missingSheetPrecedence.ts";
import { missingSheetAhead } from "../../src/engine/handedCall.ts";
import { readsArgumentWhenNeeded } from "../../src/engine/pieceByPieceCalls.ts";
import { functionRegistry } from "../../src/engine/registry.ts";
import { NA_ERROR, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, FormulaValue } from "../../src/engine/types.ts";
import { cellAt, rowAt } from "./cellAccess.ts";
import { valuesOn } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const isMissing = (arg: string): boolean => arg.startsWith("Missing!");
const naFailure = (): FormulaError => propagatedError("#N/A");

const errorCodeOf = (answer: CellValue): string | null =>
  isSpreadsheetErrorValue(answer) ? answer.code : typeof answer === "string" && answer.startsWith("#") ? answer : null;

const DATA_SHEET: SheetData = { name: "D", data: [[{ v: 1 }, { v: "=NA()" }], [{ v: 2 }]] };

/** Each formula's answer in a workbook whose only other sheet is D: A1 = 1, A2 = 2, B1 = #N/A. */
const answers = (formulas: string[]): CellValue[] => valuesOn([DATA_SHEET], formulas);

// A value below the last formula, so a table it answers is blocked like every other.
const SENTINEL = [{ v: 0 }];

/** Each formula's answer, one per row of column A, and whether it is a table: one spilled across the row, or blocked. */
function answersWithShape(formulas: string[]): { answer: CellValue; table: boolean }[] {
  const rows = [...formulas.map((v) => [{ v }]), SENTINEL];
  const sheet = new SpreadsheetEngine().calculateWorkbook([DATA_SHEET, { name: "F", data: rows }]).at(-1);
  assert.ok(sheet, "the formula sheet is calculated");
  return formulas.map((_, row) => {
    const answer = cellAt(sheet.data, row, 0);
    return { answer, table: errorCodeOf(answer) === "#SPILL!" || (rowAt(sheet.data, row)[1] ?? "") !== "" };
  });
}

describe("missingSheetBehindError", () => {
  it("names the missing-sheet argument behind an error answer, at any place the call reads", () => {
    assert.equal(missingSheetBehindError("SUM", ["NA()", "Missing!B1"], NA_ERROR, isMissing), "Missing!B1");
    assert.equal(missingSheetBehindError("QCUT", ["", "Missing!B1"], [[NA_ERROR]], isMissing), "Missing!B1");
    assert.equal(missingSheetBehindError("round", ["Missing!B1", "NA()"], NA_ERROR, isMissing), "Missing!B1");
    assert.equal(missingSheetBehindError("XLOOKUP", ["1", "A1", "Missing!B1", "2"], NA_ERROR, isMissing), "Missing!B1");
  });

  it("names nothing for an answer that is no error, an argument list without one, or none at all", () => {
    assert.equal(missingSheetBehindError("SUM", ["1", "Missing!B1"], 1, isMissing), undefined);
    assert.equal(missingSheetBehindError("SUM", ["1", "Missing!B1"], [[NA_ERROR, 1]], isMissing), undefined);
    assert.equal(missingSheetBehindError("SUM", ["1", "Missing!B1"], [[NA_ERROR], [NA_ERROR]], isMissing), undefined);
    assert.equal(missingSheetBehindError("SUM", ["NA()", "D!A1"], NA_ERROR, isMissing), undefined);
    assert.equal(missingSheetBehindError("SUM", [], NA_ERROR, isMissing), undefined);
  });

  it("names nothing at a place the call reads only when needed", () => {
    assert.equal(missingSheetBehindError("IF", ["NA()", "Missing!B1"], NA_ERROR, isMissing), undefined);
    assert.equal(missingSheetBehindError("let", ["a", "NA()", "Missing!B1"], NA_ERROR, isMissing), undefined);
    assert.equal(missingSheetBehindError("XLOOKUP", ["1", "A1", "B1", "Missing!B1"], NA_ERROR, isMissing), undefined);
    assert.equal(missingSheetBehindError("FILTER", ["A1", "NA()", "Missing!B1"], NA_ERROR, isMissing), undefined);
  });
});

/** A call's answer as the evaluator settles it around its handler: `missingSheetAhead` for a failure, the refusal for an answer. */
function settledCall(args: string[], answer: () => FormulaValue): FormulaValue {
  const call = { name: "SUM", args, failsWhole: isMissing };
  let value: FormulaValue;
  try {
    value = answer();
  } catch (failure) {
    throw missingSheetAhead(call, failure);
  }
  refuseMissingSheetBehind(call.name, args, value, isMissing);
  return value;
}

describe("missingSheetAhead", () => {
  const refOf = (answer: () => FormulaValue, args = ["NA()", "Missing!B1"]): unknown => {
    try {
      return settledCall(args, answer);
    } catch (failure) {
      return isFormulaError(failure) ? failure.display : failure;
    }
  };

  it("turns an error answered or thrown into #REF! when a missing sheet stands behind it", () => {
    assert.equal(
      refOf(() => NA_ERROR),
      "#REF!",
    );
    assert.equal(
      refOf(() => {
        throw naFailure();
      }),
      "#REF!",
    );
  });

  it("keeps a value, an error with no missing sheet, and a failure that is no formula error", () => {
    assert.equal(
      refOf(() => 3),
      3,
    );
    assert.equal(
      refOf(() => NA_ERROR, ["NA()", "D!A1"]),
      NA_ERROR,
    );
    const failure = naFailure();
    assert.equal(
      refOf(() => {
        throw failure;
      }, ["NA()"]),
      "#N/A",
    );
    const plain = new Error("too many");
    assert.equal(
      refOf(() => {
        throw plain;
      }),
      plain,
    );
  });
});

describe("a missing sheet behind an earlier error, in the engine", () => {
  it("is #REF! for the issue's functions and for calls that stop at their first argument", () => {
    const formulas = [
      "=SUM(NA(),Missing!B1:B2)",
      "=CORREL(D!A1:A2,Missing!B1:B2)",
      "=AVERAGE.WEIGHTED(NA(),Missing!B1:B2)",
      "=ROUND(NA(),Missing!B1)",
      "=COUNTIF(NA(),Missing!B1)",
      "=MATCH(NA(),Missing!B1)",
      "=INDIRECT(NA(),Missing!B1)",
      "=OFFSET(D!A1,NA(),Missing!B1)",
      "=PERCENTILE(Missing!B1,NA())",
      "=EDATE(,Missing!B1)",
      "=GCD(1/0,,Missing!B1)",
      "=INDEX(D!A1:A2,NA(),Missing!B1)",
      "=ROW(INDEX(D!A1:A2,NA(),Missing!B1))",
      "=SUM(D!A1:INDEX(D!A1:A2,NA(),Missing!B1))",
      "=IFNA(ROW(INDEX(D!A1:A2,NA(),Missing!B1)),42)",
      "=QCUT(,Missing!B1)",
      "=IFNA(ROW(XLOOKUP(1,D!A1,D!A1,99,NA(),Missing!B1)),42)",
      "=IFNA(SUM(XLOOKUP(1,D!A1,D!A1,99,NA(),Missing!B1)),42)",
      "=XLOOKUP(3,D!A1,Missing!B1,NA())",
      "=SUM(XLOOKUP(3,D!A1,Missing!B1,NA()))",
      '=SUM(XLOOKUP("x",D!B1,Missing!B1,D!B1))',
      "=SUM(XLOOKUP(3,D!A1,Missing!B1,5))",
    ];
    assert.deepEqual(
      answers(formulas),
      formulas.map(() => "#REF!"),
    );
  });

  it("keeps the answer where the reference is read only when needed", () => {
    assert.deepEqual(
      answers([
        "=IF(NA(),Missing!B1)",
        "=IF(TRUE,1,Missing!B1)",
        "=XLOOKUP(1,D!A1,D!B1,Missing!B1)",
        "=IFNA(XLOOKUP(1,D!A1,D!B1,Missing!B1),42)",
        "=XLOOKUP(1,D!A1,D!A1,Missing!B1)",
        "=FILTER(D!A1,NA(),Missing!B1)",
        "=IFERROR(Missing!B1,NA())",
        "=EDATE(,D!A1)",
        "=ROW(INDEX(D!A1:A2,2))",
      ]),
      ["#N/A", 1, "#N/A", 42, 1, "#N/A", "#N/A", "#N/A", 2],
    );
  });
});

const POOL = ["", "NA()", "1", "D!A1", "D!A1:A2", "D!B1", '"x"', "1/0", "TRUE", "-1", "{1,2}"];
const MISSING = ["Missing!B1", "Missing!B1:B2", "'No pe'!A:A"];
const GENERATED = 400;
const MOST_ARGUMENTS = 6;
const baseSeed = Number(process.env["MISSING_SHEET_ORDER_SEED"] ?? Date.now() % 1_000_000);
// SINGLE picks its cell by where the formula stands, before it reads the reference.
const CALLED = functionRegistry
  .getAllFunctions()
  .filter(
    (definition) =>
      definition.internal !== true &&
      !/RAND|NOW|TODAY|^SINGLE$/.test(definition.name) &&
      (definition.minArgs ?? 0) <= MOST_ARGUMENTS &&
      definition.maxArgs !== 0,
  )
  .map(({ name, minArgs, maxArgs }) => ({ name, least: Math.max(minArgs ?? 0, 1), most: Math.min(maxArgs ?? MOST_ARGUMENTS, MOST_ARGUMENTS) }));

/** A call to a random function with as many arguments as it takes, a missing sheet at one place it reads every time. */
function generatedCall(random: () => number): string {
  const { name, least, most } = pick(random, CALLED);
  const count = least + Math.floor(random() * (most - least + 1));
  const place = Math.floor(random() * count);
  const args = Array.from({ length: count }, (_, at) => (at === place ? pick(random, MISSING) : pick(random, POOL)));
  return readsArgumentWhenNeeded(name, place) ? generatedCall(random) : `${name}(${args.join(",")})`;
}

// A call malformed for its function (an odd count of pairs) is refused before any argument is read.
const ANSWERS_ALLOWED = new Set(["#REF!", "#ERROR!"]);

describe(`a call with a missing sheet where it reads every time answers no error but #REF! (seed ${baseSeed})`, () => {
  it("for generated functions and arguments, alone and read through SUM", () => {
    const random = seededRandom(baseSeed);
    const calls = Array.from({ length: GENERATED }, () => generatedCall(random));
    const [alone, summed] = [answersWithShape(calls.map((call) => `=${call}`)), answers(calls.map((call) => `=SUM(${call})`))];
    calls.forEach((call, index) => {
      // A table's elements are answered and read one by one, the order of #434; only one value is held to the rule.
      const { answer, table } = alone[index] ?? { answer: "", table: false };
      const [code, summedCode] = [errorCodeOf(answer), errorCodeOf(summed[index] ?? "")];
      assert.ok(table || code === null || ANSWERS_ALLOWED.has(code), `seed ${baseSeed}: =${call} answered ${code}`);
      assert.ok(table || summedCode === null || ANSWERS_ALLOWED.has(summedCode), `seed ${baseSeed}: =SUM(${call}) answered ${summedCode}`);
    });
  });
});
