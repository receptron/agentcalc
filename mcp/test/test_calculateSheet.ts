import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { indexToColumn } from "agentcalc";
import { MAX_COLUMNS, MAX_GRID_AREA, MAX_INPUT_CELLS, MAX_OUTPUT_CELLS, MAX_ROWS, MAX_SHEETS } from "../src/limits.ts";
import { calculateSheetInput, type CellInput } from "../src/schemas.ts";
import { ToolInputError } from "../src/toolInputError.ts";
import { calculateSheet } from "../src/tools/calculateSheet.ts";
import { directValue, seededRandom } from "./directEngine.ts";

describe("calculateSheet: hand-checked answers", () => {
  it("calculates values and formulas on one sheet", () => {
    const answer = calculateSheet({ sheets: [{ name: "S", cells: { A1: 2, A2: 3, A3: "=SUM(A1:A2)", B1: "=A3*10", C1: "=1/0", D1: '=A1&" apples"' } }] });
    assert.deepEqual(answer.sheets[0].cells, { A1: 2, A2: 3, A3: 5, B1: 50, C1: { error: "#DIV/0!" }, D1: "2 apples" });
    assert.deepEqual(answer.sheets[0].errors, [{ cell: "C1", message: "Division by zero" }]);
    assert.equal(answer.truncated, false);
  });

  it("follows references across sheets, a quoted name included", () => {
    const answer = calculateSheet({
      sheets: [
        { name: "My Data", cells: { A1: 10, A2: 20 } },
        { name: "Summary", cells: { A1: "=SUM('My Data'!A1:A2)", A2: "=AVERAGE('My Data'!A1:A2)" } },
      ],
    });
    assert.deepEqual(answer.sheets[1].cells, { A1: 30, A2: 15 });
  });

  it("answers well-known results", () => {
    const cells = {
      A1: "=ROUND(PMT(0.05/12,360,200000),2)",
      A2: "=ROUND(2.5,0)",
      A3: '=VLOOKUP("b",B1:C2,2,FALSE)',
      B1: "a",
      C1: 1,
      B2: "b",
      C2: 2,
      A4: "=IF(A2>2,TRUE,FALSE)",
      A5: '=TEXTJOIN("-",TRUE,B1:B2)',
    };
    const answer = calculateSheet({ sheets: [{ name: "S", cells }] }).sheets[0].cells;
    assert.equal(answer["A1"], -1073.64);
    assert.equal(answer["A2"], 3);
    assert.equal(answer["A3"], 2);
    assert.equal(answer["A4"], true);
    assert.equal(answer["A5"], "a-b");
  });

  it("answers every spilled cell, and a blocked spill as #SPILL!", () => {
    const spilled = calculateSheet({ sheets: [{ name: "S", cells: { A1: "=SEQUENCE(2,2)" } }] }).sheets[0].cells;
    assert.deepEqual(spilled, { A1: 1, B1: 2, A2: 3, B2: 4 });
    const blocked = calculateSheet({ sheets: [{ name: "S", cells: { A1: "=SEQUENCE(2)", A2: "x" } }] }).sheets[0].cells;
    assert.deepEqual(blocked, { A1: { error: "#SPILL!" }, A2: "x" });
  });

  it("answers a blank given as null, a reference to it as 0, and text that spells an error as text", () => {
    const answer = calculateSheet({ sheets: [{ name: "S", cells: { A1: null, A2: "=A1", A3: "#N/A", A4: "=ISTEXT(A3)" } }] }).sheets[0].cells;
    assert.deepEqual(answer, { A1: null, A2: 0, A3: "#N/A", A4: true });
  });

  it("reports the engine's messages for a circular reference, an unknown function and a bad sheet", () => {
    const answer = calculateSheet({ sheets: [{ name: "S", cells: { A1: "=A1+1", A2: "=FOO(1)", A3: "=Nope!A1" } }] }).sheets[0];
    assert.deepEqual(answer.cells, { A1: { error: "#REF!" }, A2: { error: "#NAME?" }, A3: { error: "#REF!" } });
    assert.deepEqual(
      answer.errors.map(({ cell }) => cell),
      ["A1", "A2", "A3"],
    );
  });
});

describe("calculateSheet: output at the limits", () => {
  it("answers every given cell across sheets at the input limit, cutting only spilled cells", () => {
    const half = MAX_INPUT_CELLS / 2;
    const column = (length: number) => Object.fromEntries(Array.from({ length }, (_, index) => [`A${index + 1}`, index]));
    const full = calculateSheet({
      sheets: [
        { name: "S", cells: column(half) },
        { name: "T", cells: { ...column(half - 1), B1: "=SEQUENCE(3)" } },
      ],
    });
    assert.deepEqual(
      full.sheets.map(({ cells }) => Object.keys(cells).length),
      [half, half],
    );
    assert.deepEqual(full.sheets[1].cells["B1"], 1);
    assert.equal(full.truncated, true);
  });

  it("cuts a spill past MAX_OUTPUT_CELLS and says so", () => {
    const answer = calculateSheet({ sheets: [{ name: "S", cells: { A1: `=SEQUENCE(${MAX_OUTPUT_CELLS + 5})` } }] });
    assert.equal(Object.keys(answer.sheets[0].cells).length, MAX_OUTPUT_CELLS);
    assert.equal(answer.truncated, true);
  });
});

describe("calculateSheet: the same answers as agentcalc called directly", () => {
  const SEED = 20_261_213;
  const CASES = 200;
  const GRID_SIZE = 4;
  const random = seededRandom(SEED);
  const pick = <T>(choices: readonly T[]): T => choices[Math.floor(random() * choices.length)];
  const address = (row: number, col: number) => `${indexToColumn(col)}${row + 1}`;
  const someAddress = () => address(Math.floor(random() * GRID_SIZE), Math.floor(random() * GRID_SIZE));
  const formulas = [
    () => `=${someAddress()}+${someAddress()}`,
    () => `=SUM(A1:${someAddress()})`,
    () => `=${someAddress()}/${someAddress()}`,
    () => `=IF(${someAddress()}>2,"big",${someAddress()})`,
    () => `=AVERAGE(${someAddress()},${someAddress()})`,
    () => `=CONCAT(${someAddress()},"-")`,
  ];
  const someCell = (): CellInput => pick<() => CellInput>([() => Math.round(random() * 10) - 3, () => "t", () => true, () => null, () => pick(formulas)()])();

  it(`agrees on ${CASES} generated sheets (seed ${SEED})`, () => {
    Array.from({ length: CASES }).forEach(() => {
      const grid: CellInput[][] = Array.from({ length: GRID_SIZE }, () => Array.from({ length: GRID_SIZE }, someCell));
      const cells = Object.fromEntries(grid.flatMap((row, r) => row.map((cell, c): [string, CellInput] => [address(r, c), cell])));
      const answer = calculateSheet({ sheets: [{ name: "Sheet1", cells }] }).sheets[0].cells;
      grid.forEach((row, r) => row.forEach((_, c) => assert.deepEqual(answer[address(r, c)], directValue(grid, r, c), JSON.stringify(cells))));
    });
  });
});

describe("calculateSheet: refused inputs", () => {
  const refuses = (sheets: Parameters<typeof calculateSheet>[0]["sheets"], pattern: RegExp) =>
    assert.throws(
      () => calculateSheet({ sheets }),
      (error) => error instanceof ToolInputError && pattern.test(error.message),
    );

  it("refuses an address that is not A1, or one given twice in two cases", () => {
    refuses([{ name: "S", cells: { $A$1: 1 } }], /plain A1 address/);
    refuses([{ name: "S", cells: { a1: 1, A1: 2 } }], /given twice/);
  });

  it("refuses two sheets of one name, in any case", () => {
    refuses(
      [
        { name: "S", cells: {} },
        { name: "s", cells: {} },
      ],
      /Two sheets/,
    );
  });

  it("refuses more cells than MAX_INPUT_CELLS and a formula past its length limit", () => {
    const many = Object.fromEntries(Array.from({ length: MAX_INPUT_CELLS + 1 }, (_, index) => [`A${index + 1}`, 1]));
    refuses([{ name: "S", cells: many }], /limit is/);
    refuses([{ name: "S", cells: { A1: `=${"1+".repeat(5000)}1` } }], /characters; the limit/);
  });

  it("refuses sparse cells whose grid passes MAX_GRID_AREA, and takes the same count packed near A1", () => {
    const lastColumn = indexToColumn(MAX_COLUMNS - 1);
    const rows = Math.floor(MAX_GRID_AREA / MAX_COLUMNS) + 1;
    assert.ok(rows <= MAX_ROWS);
    const sparse = Object.fromEntries(Array.from({ length: rows }, (_, index) => [`${lastColumn}${index + 1}`, 1]));
    refuses([{ name: "S", cells: sparse }], /grid cells/);
    const packed = Object.fromEntries(Array.from({ length: rows }, (_, index) => [`A${index + 1}`, 1]));
    assert.equal(Object.keys(calculateSheet({ sheets: [{ name: "S", cells: packed }] }).sheets[0].cells).length, rows);
  });

  it("leaves wrong types, empty and over-long names and too many sheets to the schema", () => {
    const bad = [
      { sheets: [] },
      { sheets: [{ name: "", cells: {} }] },
      { sheets: [{ name: "x".repeat(32), cells: {} }] },
      { sheets: [{ name: "S", cells: { A1: { v: 1 } } }] },
      { sheets: [{ name: "S", cells: { A1: [1] } }] },
      { sheets: [{ name: "S" }] },
      { sheets: Array.from({ length: MAX_SHEETS + 1 }, (_, index) => ({ name: `S${index}`, cells: {} })) },
      {},
    ];
    bad.forEach((input) => assert.equal(calculateSheetInput.safeParse(input).success, false, JSON.stringify(input).slice(0, 80)));
  });
});
