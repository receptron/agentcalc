// VSTACK and HSTACK given an argument that is one error value answer that error alone, the first such
// argument winning; an error inside an array or in a referenced cell stays a cell of the stacked table
// (tests/engine/fixtures/stack-scalar-error-excel.json).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { stackScalarError } from "../../src/engine/functions/stackScalarError.ts";
import { isOneValueArgument } from "../../src/engine/functions/table-args.ts";
import { DIV_ZERO_ERROR, NA_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { assertRecordedCase, recordedCases } from "./recordedExcelCases.ts";

describe("VSTACK and HSTACK given a scalar error, against Excel's recorded answers", () => {
  recordedCases("stack-scalar-error-excel.json").forEach((recorded) => {
    it(`${recorded.file} ${recorded.id}: ${recorded.formula}`, () => assertRecordedCase(recorded));
  });
});

const oneValue = (value: CellValue) => ({ table: [[value]], oneValue: true });

describe("stackScalarError", () => {
  it("answers the first argument that is one value and an error", () => {
    assert.equal(stackScalarError([oneValue(7), oneValue(DIV_ZERO_ERROR)]), DIV_ZERO_ERROR);
    assert.equal(stackScalarError([oneValue(NA_ERROR), oneValue(DIV_ZERO_ERROR)]), NA_ERROR);
    assert.equal(stackScalarError([{ table: [[NA_ERROR]], oneValue: false }, oneValue(DIV_ZERO_ERROR)]), DIV_ZERO_ERROR);
  });

  it("is null for an array or a reference holding an error, a table of several cells, and no arguments", () => {
    assert.equal(stackScalarError([]), null);
    assert.equal(stackScalarError([{ table: [[NA_ERROR]], oneValue: false }]), null);
    assert.equal(stackScalarError([{ table: [[NA_ERROR, 1]], oneValue: true }]), null);
    assert.equal(stackScalarError([{ table: [], oneValue: true }]), null);
    assert.equal(stackScalarError([{ table: [["#N/A text"]], oneValue: true }]), null);
  });
});

describe("isOneValueArgument", () => {
  it("is true for a number, a calculation and a call answering one value", () => {
    ["7", "1/0", "NA()", '"a"+1', "A1+0", "IF(TRUE,NA())", "#REF!"].forEach((arg) => assert.equal(isOneValueArgument(arg), true, arg));
  });

  it("is false for a reference, an array literal and a call that may answer an array", () => {
    ["A1", " A1 ", "$A$1:B2", "Sheet2!A1", "{#N/A}", "A1:A2+0", "INDEX(A1:A2,1)", "SEQUENCE(2)"].forEach((arg) =>
      assert.equal(isOneValueArgument(arg), false, arg),
    );
  });
});

const ROWS: StoredCellValue[][] = [["=1/0", 5]];

describe("a scalar error argument of VSTACK and HSTACK", () => {
  it("is the whole answer, nothing spilled", () => {
    assert.deepEqual(spilledBeside("=VSTACK(A1:B1,1/0)", ROWS), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=HSTACK(7,A1:B1,NA(),1/0)", ROWS), [["#N/A"]]);
    assert.deepEqual(spilledBeside('=IFERROR(VSTACK(7,"a"+1),9)', ROWS), [[9]]);
  });

  it("stays a cell when it is in a referenced cell or an array literal", () => {
    assert.deepEqual(spilledBeside("=VSTACK(7,A1)", ROWS), [[7], ["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=HSTACK(A1:B1,{#N/A})", ROWS), [["#DIV/0!", 5, "#N/A"]]);
  });
});

/** Each generated argument with what Excel stacks for it, or the error it answers alone. */
const ARGUMENTS: readonly { text: string; table: CellValue[][]; alone?: string }[] = [
  { text: "7", table: [[7]] },
  { text: '"a"', table: [["a"]] },
  { text: "TRUE", table: [[true]] },
  { text: "1/0", table: [], alone: "#DIV/0!" },
  { text: "NA()", table: [], alone: "#N/A" },
  { text: "SQRT(-1)", table: [], alone: "#NUM!" },
  { text: "{#N/A}", table: [["#N/A"]] },
  {
    text: "{1,2;3,4}",
    table: [
      [1, 2],
      [3, 4],
    ],
  },
  { text: "A1", table: [["#DIV/0!"]] },
  { text: "A1:B1", table: [["#DIV/0!", 5]] },
];

const SEED = 20261207;
const CALLS = 150;
const MAX_ARGS = 4;
// Park–Miller: the product stays below 2^53, so every step is exact in a double.
const PARK_MILLER_MULTIPLIER = 16807;
const PARK_MILLER_MODULUS = 2 ** 31 - 1;

function* indices(seed: number): Generator<number> {
  let state = seed;
  for (;;) {
    state = (state * PARK_MILLER_MULTIPLIER) % PARK_MILLER_MODULUS;
    yield state;
  }
}

const padded = (row: CellValue[], width: number): CellValue[] => [...row, ...Array.from({ length: width - row.length }, () => "#N/A")];

function vstacked(tables: CellValue[][][]): CellValue[][] {
  const width = Math.max(...tables.map((table) => table[0]?.length ?? 0));
  return tables.flat().map((row) => padded(row, width));
}

const transposed = (table: CellValue[][]): CellValue[][] => (table[0] ?? []).map((_, col) => table.map((row) => row[col] ?? ""));

const hstacked = (tables: CellValue[][][]): CellValue[][] => transposed(vstacked(tables.map(transposed)));

describe("VSTACK and HSTACK over generated arguments", () => {
  it(`answer the first scalar error alone, else the stacked tables (seed ${SEED})`, () => {
    const next = indices(SEED);
    const pick = (count: number): number => (next.next().value ?? 0) % count;
    const answeredAlone = new Set(
      Array.from({ length: CALLS }, () => {
        const picked = Array.from({ length: 1 + pick(MAX_ARGS) }, () => ARGUMENTS[pick(ARGUMENTS.length)] ?? ARGUMENTS[0]);
        const vertical = pick(2) === 0;
        const formula = `=${vertical ? "VSTACK" : "HSTACK"}(${picked.map((arg) => arg?.text).join(",")})`;
        const alone = picked.find((arg) => arg?.alone)?.alone;
        const tables = picked.map((arg) => arg?.table ?? []);
        const expected = alone ? [[alone]] : vertical ? vstacked(tables) : hstacked(tables);
        assert.deepEqual(spilledBeside(formula, ROWS), expected, formula);
        return alone !== undefined;
      }),
    );
    assert.ok(answeredAlone.has(true) && answeredAlone.has(false), "both kinds generated");
  });
});
