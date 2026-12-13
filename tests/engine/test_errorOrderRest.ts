// Which argument's failure a function answers, rest of #680's error-order row: the pure rules, Excel's recorded
// answers (tests/engine/fixtures/error-order-rest-excel.json), and generated properties over argument mixes
// (error position × error kind × shape). Generated cases print their seed; rerun one with ERROR_ORDER_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { soleErrorOf, soleErrorOfCells } from "../../src/engine/functions/soleError.ts";
import { percentOfError } from "../../src/engine/functions/percent-of-math.ts";
import { isRefusal } from "../../src/engine/functions/referencedError.ts";
import { DIV_ZERO_ERROR, errorCodeOf, NA_ERROR, NUM_ERROR, spreadsheetError, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";
import { valuesOf } from "./formulaColumns.ts";
import { pick, seededRandom, type Random } from "./seededRandom.ts";

const REFUSED = spreadsheetError("#ERROR!");

describe("soleErrorOf", () => {
  it("is the error of a table that is one error value", () => {
    assert.equal(soleErrorOf([[NA_ERROR]]), NA_ERROR);
    assert.equal(soleErrorOfCells([DIV_ZERO_ERROR]), DIV_ZERO_ERROR);
  });

  it("is null for one value that is no error, for an error among several cells, and for nothing", () => {
    [[[1]], [[""]], [[NA_ERROR, 1]], [[NA_ERROR], [2]], [], [[]]].forEach((table) => assert.equal(soleErrorOf(table), null, JSON.stringify(table)));
    [[], [1], ["#N/A"], [NA_ERROR, NA_ERROR]].forEach((cells) => assert.equal(soleErrorOfCells(cells), null, JSON.stringify(cells)));
  });
});

describe("percentOfError and isRefusal", () => {
  it("reads an error from a range or an array as #NUM!, one written as the argument as itself", () => {
    assert.equal(percentOfError(NA_ERROR, false), NUM_ERROR);
    assert.equal(percentOfError(DIV_ZERO_ERROR, true), DIV_ZERO_ERROR);
    assert.equal(percentOfError(NUM_ERROR, false), NUM_ERROR);
  });

  it("keeps the engine's refusal, which is no Excel error", () => {
    assert.equal(isRefusal(REFUSED), true);
    [NA_ERROR, VALUE_ERROR, "#ERROR!", "", 0, null].forEach((value) => assert.equal(isRefusal(value), false, String(value)));
    assert.equal(percentOfError(REFUSED, false), REFUSED);
  });
});

describe("which argument's failure wins, against Excel's recorded answers", () => {
  recordedCases("error-order-rest-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

/** Column A: one error of each kind, and text; B: numbers; C: numbers with an error among them; D: cash flows. */
const COLUMNS = [
  ["=NA()", "=1/0", '="a"+1', "=SQRT(-1)", "x"],
  [1, 2, 4],
  [2, "=NA()", 5],
  [-100, 60, 60],
];
const ERROR_CELLS: Readonly<Record<string, string>> = { A1: "#N/A", A2: "#DIV/0!", A3: "#VALUE!", A4: "#NUM!", "A1:A1": "#N/A" };
const WRITTEN_ERRORS: Readonly<Record<string, string>> = { "NA()": "#N/A", "1/0": "#DIV/0!" };
const ANY_ERROR = { ...ERROR_CELLS, ...WRITTEN_ERRORS };
const TEXTS = ["A5", '"x"'];
const OTHERS = ["B1:B3", "C1:C3", "D1:D3", "2", "1", "0", "-1", "TRUE", "{1,2,3}", "{1,#N/A,3}", "0.1"];
const POOL = [...Object.keys(ANY_ERROR), ...TEXTS, ...OTHERS];

const answerOf = (value: CellValue | undefined): CellValue | undefined => errorCodeOf(value) ?? value;
const answersOf = (formulas: string[]): (CellValue | undefined)[] => valuesOf(formulas, COLUMNS).map(answerOf);
const someArgs = (random: Random, count: number): string[] => Array.from({ length: count }, () => pick(random, POOL));

const CASES = 300;
const baseSeed = Number(process.env["ERROR_ORDER_SEED"] ?? Date.now() % 1_000_000);

/** Each table function with how many arguments may follow its array. */
const TABLE_FUNCTIONS: Readonly<Record<string, number>> = { SORT: 3, UNIQUE: 2, WRAPCOLS: 2, WRAPROWS: 2, EXPAND: 3, ARRAYTOTEXT: 1, SORTBY: 4 };

/** Each call answers the error value it was written with. */
function assertEachAnswersItsError(calls: { formula: string; error: string }[]): void {
  answersOf(calls.map(({ formula }) => formula)).forEach((answer, i) =>
    assert.equal(answer, ANY_ERROR[calls[i]?.error ?? ""], `${calls[i]?.formula} (seed ${baseSeed})`),
  );
}

describe(`generated argument mixes (seed ${baseSeed})`, () => {
  it("an array argument that is one error value answers that error, whatever follows", () => {
    const random = seededRandom(baseSeed);
    const calls = Array.from({ length: CASES }, () => {
      const name = pick(random, Object.keys(TABLE_FUNCTIONS));
      const error = pick(random, Object.keys(ANY_ERROR));
      return { formula: `=${name}(${[error, ...someArgs(random, 1 + Math.floor(random() * (TABLE_FUNCTIONS[name] ?? 1)))].join(",")})`, error };
    });
    assertEachAnswersItsError(calls);
  });

  it("a by_array of SORTBY that is one error value answers that error ahead of the size check", () => {
    const random = seededRandom(baseSeed + 1);
    const calls = Array.from({ length: CASES }, () => {
      const error = pick(random, Object.keys(ANY_ERROR));
      const leading = pick(random, [[], ["C1:C3", "1"], ["D1:D3", "-1"]]);
      return { formula: `=SORTBY(B1:B3,${[...leading, error, ...someArgs(random, Math.floor(random() * 3))].join(",")})`, error };
    });
    assertEachAnswersItsError(calls);
  });

  it("TEXTJOIN answers ignore_empty's failure ahead of the delimiter's", () => {
    const random = seededRandom(baseSeed + 2);
    const failing = [...Object.keys(ANY_ERROR), ...TEXTS, "B1:B3"];
    const calls = Array.from({ length: CASES }, () => {
      const ignoreEmpty = pick(random, failing);
      return [`=TEXTJOIN(${pick(random, POOL)},${ignoreEmpty},${pick(random, POOL)})`, `=TEXTJOIN(",",${ignoreEmpty},"a")`];
    });
    const answers = answersOf(calls.flat());
    calls.forEach(([both = ""], i) => {
      assert.match(String(answers[2 * i + 1]), /^#/, `${calls[i]?.[1]} (seed ${baseSeed})`);
      assert.equal(answers[2 * i], answers[2 * i + 1], `${both} (seed ${baseSeed})`);
    });
  });

  it("MID and MIDB answer #VALUE! for a start_num that is text, whatever num_chars is", () => {
    const random = seededRandom(baseSeed + 3);
    const formulas = Array.from(
      { length: CASES },
      () =>
        `=${pick(random, ["MID", "MIDB"])}("abc",${pick(random, TEXTS)},${pick(
          random,
          POOL.filter((arg) => !arg.includes(":")),
        )})`,
    );
    answersOf(formulas).forEach((answer, i) => assert.equal(answer, "#VALUE!", `${formulas[i]} (seed ${baseSeed})`));
  });
});

describe(`generated argument mixes (seed ${baseSeed})`, () => {
  it("PERCENTOF reads an error from a reference or an array as #NUM!, one written in place as itself", () => {
    const fromCells = [...Object.keys(ERROR_CELLS), "C1:C3", "{1,#N/A,3}"];
    const random = seededRandom(baseSeed + 4);
    const calls = Array.from({ length: CASES }, () => {
      const [first, second] = [pick(random, [...fromCells, ...Object.keys(WRITTEN_ERRORS)]), pick(random, POOL)];
      return { formula: `=PERCENTOF(${first},${second})`, expected: WRITTEN_ERRORS[first] ?? "#NUM!" };
    });
    answersOf(calls.map(({ formula }) => formula)).forEach((answer, i) => assert.equal(answer, calls[i]?.expected, `${calls[i]?.formula} (seed ${baseSeed})`));
  });

  it("IRR and MIRR answer a failing rate ahead of the values, and values that are one error after it", () => {
    const random = seededRandom(baseSeed + 5);
    const calls = Array.from({ length: CASES }, () => {
      const [values, rate] = [pick(random, [...Object.keys(ERROR_CELLS), "D1:D3"]), pick(random, [...Object.keys(ANY_ERROR), "0.1"])];
      const irr = random() < 0.5;
      const formula = irr ? `=IRR(${values},${rate})` : `=MIRR(${values},${rate},0.1)`;
      const valuesError = ERROR_CELLS[values];
      return { formula, expected: ANY_ERROR[rate] ?? (valuesError && irr ? "#VALUE!" : valuesError) };
    });
    answersOf(calls.map(({ formula }) => formula)).forEach((answer, i) => {
      const expected = calls[i]?.expected;
      if (expected !== undefined) assert.equal(answer, expected, `${calls[i]?.formula} (seed ${baseSeed})`);
      else assert.equal(typeof answer, "number", `${calls[i]?.formula} (seed ${baseSeed})`);
    });
  });

  it("PHONETIC of a cell holding an error is empty text", () => {
    assert.deepEqual(
      answersOf(Object.keys(ERROR_CELLS).map((cell) => `=PHONETIC(${cell})`)),
      Object.keys(ERROR_CELLS).map(() => ""),
    );
  });
});
