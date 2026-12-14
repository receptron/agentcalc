// A pivot's value fields shown against a base field, end to end: reading baseField and baseItem, PIVOTSHOWAS as a
// formula, pivots drawn through it beside fields shown otherwise, GETPIVOTDATA, and a property over generated pivots.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readPivotTables } from "../../src/engine/pivotTables.ts";
import { BASE_FIELD_PROBLEM, BASE_ITEM_PROBLEM } from "../../src/engine/pivotBases.ts";
import { errorCodeOf } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { calculatedP } from "./pivotWorkbook.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const PLACED = { source: "Data!A1:E8", at: "A1" };

const read = (values: unknown[], axes: Record<string, unknown> = {}): ReturnType<typeof readPivotTables> =>
  readPivotTables([{ ...PLACED, rows: ["Region", "Month"], columns: ["Product"], values, ...axes }]);

describe("reading baseField and baseItem", () => {
  it("keeps each field's base by the pivot's own spelling, an item kept as written, absent with no base", () => {
    const { pivots, problems } = read([
      "Sales",
      { field: "Sales", showAs: "runningTotalIn", baseField: "month" },
      { field: "Sales", showAs: "differenceFrom", baseField: "Product", baseItem: "(previous)" },
      { field: "Sales", showAs: "percentDifferenceFrom", baseField: "Region", baseItem: 7 },
    ]);
    assert.deepEqual(problems, []);
    assert.deepEqual(pivots[0]?.bases, [null, { field: "Month" }, { field: "Product", item: "(previous)" }, { field: "Region", item: 7 }]);
    assert.equal(read([{ field: "Sales", showAs: "percentOfRowTotal", baseField: "Month" }]).pivots[0]?.bases, undefined);
  });

  it("leaves out, saying why, a base field that is no row or column field and a difference with no base item", () => {
    const problems = (value: Record<string, unknown>): string[] => read([{ field: "Sales", ...value }]).problems;
    assert.deepEqual(problems({ showAs: "runningTotalIn" }), [`pivot 1: ${BASE_FIELD_PROBLEM}`]);
    assert.deepEqual(problems({ showAs: "runningTotalIn", baseField: "Sales" }), [`pivot 1: ${BASE_FIELD_PROBLEM}`]);
    assert.deepEqual(problems({ showAs: "runningTotalIn", baseField: 3 }), [`pivot 1: ${BASE_FIELD_PROBLEM}`]);
    assert.deepEqual(problems({ showAs: "differenceFrom", baseField: "Month" }), [`pivot 1: ${BASE_ITEM_PROBLEM}`]);
    assert.deepEqual(problems({ showAs: "differenceFrom", baseField: "Month", baseItem: "" }), [`pivot 1: ${BASE_ITEM_PROBLEM}`]);
    assert.deepEqual(problems({ showAs: "percentDifferenceFrom", baseField: "Month", baseItem: { item: 1 } }), [`pivot 1: ${BASE_ITEM_PROBLEM}`]);
    [Infinity, -Infinity, Number.NaN].forEach((baseItem) =>
      assert.deepEqual(problems({ showAs: "differenceFrom", baseField: "Month", baseItem }), [`pivot 1: ${BASE_ITEM_PROBLEM}`]),
    );
    assert.deepEqual(read([{ field: "Sales", showAs: "runningTotalIn", baseField: "Product" }], { columns: [] }).problems, [`pivot 1: ${BASE_FIELD_PROBLEM}`]);
  });
});

const SOURCE: (string | number)[][] = [
  ["Region", "Month", "Sales"],
  ["East", 1, 10],
  ["East", 2, 20],
  ["West", 1, 5],
  ["West", 3, 7],
];

const REFERENCED_ROWS: (string | number)[][] = [
  ["R", "C", "V"],
  ["a", "x", 1],
  ["b", "y", 2],
  ["c", "x", 3],
];

// A pivot drawn at E1 and the formula at J1, so the formula reads the pivot through a reference.
function shownFromReferencedPivot(formula: string, rows = REFERENCED_ROWS, pivot = "=PIVOTBY(A1:A4,B1:B4,C1:C4,SUM,3,1,,1)"): CellValue[][] {
  const data = rows.map((row, r) => [...row, "", r === 0 ? pivot : "", "", "", "", "", r === 0 ? formula : ""].map((v) => ({ v })));
  const [calculated] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (calculated?.data ?? []).map((row) => row.slice(9));
}

const GROUP_BY = "GROUPBY(B1:B5,C1:C5,SUM,3,1)";
const MALFORMED_FORMULAS = [
  `=PIVOTSHOWAS(${GROUP_BY},1,0,1,1,"percentOfRowTotal","Month")`,
  `=PIVOTSHOWAS(${GROUP_BY},1,0,1,1,"differenceFrom","Month")`,
  `=PIVOTSHOWAS(${GROUP_BY},0,0,1,1,"runningTotalIn","Month")`,
  `=PIVOTSHOWAS(${GROUP_BY},1,0,1.5,1,"runningTotalIn","Month")`,
  `=PIVOTSHOWAS(${GROUP_BY},1,-1,1,1,"runningTotalIn","Month")`,
  `=PIVOTSHOWAS(${GROUP_BY},1,0,1,2,"runningTotalIn","Month")`,
  `=PIVOTSHOWAS(${GROUP_BY},1,0,1,1,"runningTotalIn","Region")`,
  `=PIVOTSHOWAS(${GROUP_BY},"x",0,1,1,"runningTotalIn","Month")`,
];
const MISFIT_FORMULAS = [
  `=PIVOTSHOWAS(${GROUP_BY},1,0,2,1,"runningTotalIn","Month")`,
  `=PIVOTSHOWAS(GROUPBY(B1:B5,HSTACK(C1:C5,C1:C5),SUM,3,1),1,0,1,1,"runningTotalIn","Month")`,
  `=PIVOTSHOWAS(PIVOTBY(A1:A5,B1:B5,HSTACK(C1:C5,C1:C5),SUM,3,1,,1),1,1,3,1,"runningTotalIn","Month")`,
];
const ERROR_ARGUMENT_ANSWERS: [string, string][] = [
  ['=PIVOTSHOWAS(NA(),1,0,1,1,"runningTotalIn","Month")', "#N/A"],
  [`=PIVOTSHOWAS(${GROUP_BY},1,0,1,1,"runningTotalIn",1/0)`, "#DIV/0!"],
  [`=PIVOTSHOWAS(${GROUP_BY},1,0,1,1,NA(),"Month")`, "#N/A"],
  [`=PIVOTSHOWAS(${GROUP_BY},1,0,1,1,1/0,"Month")`, "#DIV/0!"],
  [`=PIVOTSHOWAS(${GROUP_BY},1,0,1,1,"differenceFrom","Month",NA())`, "#N/A"],
  [`=PIVOTSHOWAS(${GROUP_BY},1,0,1,0,"differenceFrom","Month",NA())`, "#N/A"],
  [`=PIVOTSHOWAS(${GROUP_BY},1,0,1,0,"differenceFrom","Month",1/0)`, "#DIV/0!"],
  [`=PIVOTSHOWAS(${GROUP_BY},0,-1,1.5,0,"percentOfRowTotal","Month",NA())`, "#N/A"],
  [`=PIVOTSHOWAS(${GROUP_BY},0,0,1,NA(),"runningTotalIn","Month")`, "#N/A"],
  [`=PIVOTSHOWAS(${GROUP_BY},"x",0,1,1,"differenceFrom","Month",NA())`, "#N/A"],
  [`=PIVOTSHOWAS(${GROUP_BY},1,"x",1,"y","runningTotalIn",1/0)`, "#DIV/0!"],
];

const answerOf = (formula: string): CellValue => spilledBeside(formula, SOURCE)[0]?.[0] ?? "";

describe("PIVOTSHOWAS", () => {
  it("shows GROUPBY's and PIVOTBY's tables, the grand totals blank", () => {
    assert.deepEqual(spilledBeside('=PIVOTSHOWAS(GROUPBY(B1:B5,C1:C5,SUM,3,1),1,0,1,1,"runningTotalIn","Month")', SOURCE), [
      ["Month", "Sales"],
      [1, 15],
      [2, 35],
      [3, 42],
      ["合計", ""],
    ]);
    assert.deepEqual(spilledBeside('=PIVOTSHOWAS(PIVOTBY(A1:A5,B1:B5,C1:C5,SUM,3,1,,1),1,1,1,1,"differenceFrom","Month",1)', SOURCE), [
      ["", "Month", "", "", ""],
      ["", 1, 2, 3, "合計"],
      ["Region", "Sales", "Sales", "Sales", "Sales"],
      ["East", "", 10, "", ""],
      ["West", "", "", 2, ""],
      ["合計", "", 5, -8, ""],
    ]);
  });

  it("finds a column field by its place, a blank field name ahead of it", () => {
    const rows = [
      ["R", "", "B", "V"],
      ["e", "x", 1, 3],
      ["e", "x", 2, 5],
      ["e", "y", 1, 7],
    ];
    const drawn = spilledBeside('=PIVOTSHOWAS(PIVOTBY(A1:A4,B1:C4,D1:D4,SUM,3,1,,2),1,2,1,1,"runningTotalIn","B")', rows);
    assert.deepEqual(drawn.at(-2), ["e", 3, 8, "", 7, "", ""]);
  });

  it("keeps a referenced pivot's blank cells blank, as a spill reference or a range", () => {
    ['=PIVOTSHOWAS(E1#,1,1,1,1,"runningTotalIn","R")', '=PIVOTSHOWAS(E1:H7,1,1,1,1,"runningTotalIn","R")'].forEach((formula) =>
      assert.deepEqual(
        shownFromReferencedPivot(formula)
          .slice(3, 6)
          .map((row) => row[1]),
        [1, "", 4],
        formula,
      ),
    );
  });
});

describe("PIVOTSHOWAS arguments", () => {
  it("keeps PIVOTBY's headers over no rows and blanks its grand total, the base a row or a column field", () => {
    const headerOnly = [["R", "C", "V"]];
    const empty = "PIVOTBY(A1:A1,B1:B1,C1:C1,SUM,3,1,,1)";
    const codesOrCells = (table: CellValue[][]): CellValue[][] => table.map((row) => row.map((cell) => errorCodeOf(cell) ?? cell));
    ["R", "C"].forEach((field) =>
      assert.deepEqual(codesOrCells(spilledBeside(`=PIVOTSHOWAS(${empty},1,1,1,1,"runningTotalIn","${field}")`, headerOnly)), [
        ["#N/A", "#N/A"],
        ["R", "V"],
        ["合計", ""],
      ]),
    );
    const throughReference = shownFromReferencedPivot('=PIVOTSHOWAS(E1#,1,1,1,1,"runningTotalIn","R")', headerOnly, `=${empty}`);
    assert.deepEqual(codesOrCells(throughReference.slice(0, 3).map((row) => row.slice(0, 2))), [
      ["#N/A", "#N/A"],
      ["R", "V"],
      ["合計", ""],
    ]);
  });

  it("does not take a three-row GROUPBY for an empty PIVOTBY, its headers even text spelling #N/A", () => {
    const formula = '=PIVOTSHOWAS(GROUPBY(A1:A2,B1:B2,SUM,3,1),1,1,1,1,"runningTotalIn","bogus")';
    [
      ["R", "V"],
      ['="#N/A"', '="#N/A"'],
    ].forEach((header) => assert.equal(errorCodeOf(spilledBeside(formula, [header, ["r", 3]])[0]?.[0] ?? ""), "#VALUE!", header.join()));
  });

  it("takes a base item that is the same cell before one that is a number's text", () => {
    const rows = [
      ["K", "V"],
      [1, 3],
      ['="1"', 5],
      [2, 9],
    ];
    const drawn = spilledBeside('=PIVOTSHOWAS(GROUPBY(A1:A4,B1:B4,SUM,3,1),1,0,1,1,"differenceFrom","K","1")', rows);
    assert.deepEqual(
      drawn.slice(1, -1).map((row) => row[1]),
      [-2, 4, ""],
    );
  });

  it("answers #VALUE! for a malformed argument or a table that does not fit its fields", () => {
    [...MALFORMED_FORMULAS, ...MISFIT_FORMULAS].forEach((formula) => assert.equal(errorCodeOf(answerOf(formula)), "#VALUE!", formula));
  });

  it("answers the error its table or an argument is", () => {
    ERROR_ARGUMENT_ANSWERS.forEach(([formula, code]) => assert.equal(errorCodeOf(answerOf(formula)), code, formula));
  });
});

const SALES_PIVOT = { source: "Data!A1:C5", at: "A1", rows: ["Region", "Month"] };
const MIXED_VALUES = [
  "Sales",
  { field: "Sales", showAs: "percentOfGrandTotal" },
  { field: "Sales", showAs: "runningTotalIn", baseField: "Month" },
  { field: "Sales", function: "COUNT", showAs: "differenceFrom", baseField: "Region", baseItem: "East" },
];

describe("a pivot with value fields shown against a base field", () => {
  it("draws each field its own way: as is, as a share, as a running total, as a difference", () => {
    const drawn = calculatedP({ data: SOURCE, pivots: [{ ...SALES_PIVOT, values: MIXED_VALUES }] });
    assert.deepEqual(drawn, [
      ["Region", "Month", "Sales", "Sales", "Sales", "Sales"],
      ["East", 1, 10, 10 / 42, 10, ""],
      ["East", 2, 20, 20 / 42, 30, ""],
      ["East", "", 30, 30 / 42, "", ""],
      ["West", 1, 5, 5 / 42, 5, 0],
      ["West", 3, 7, 7 / 42, 12, ""],
      ["West", "", 12, 12 / 42, "", 0],
      ["総計", "", 42, 1, "", ""],
    ]);
  });

  it("keeps the report filter rows above, and draws an empty pivot's shell", () => {
    const filtered = { ...SALES_PIVOT, rows: ["Month"], values: [{ field: "Sales", showAs: "runningTotalIn", baseField: "Month" }] };
    const kept = calculatedP({ data: SOURCE, pivots: [{ ...filtered, filters: [{ field: "Region", items: ["West"] }] }] });
    assert.deepEqual(kept, [
      ["Region", "West"],
      ["", ""],
      ["Month", "Sales"],
      [1, 5],
      [3, 12],
      ["合計", ""],
    ]);
    const none = calculatedP({ data: SOURCE, pivots: [{ ...filtered, filters: [{ field: "Region", items: ["North"] }] }] });
    assert.deepEqual(none, [
      ["Region", "North"],
      ["", ""],
      ["Month", "Sales"],
      ["合計", ""],
    ]);
  });

  it("answers #N/A from GETPIVOTDATA for such a field, and the value for the others", () => {
    const pivot = {
      ...SALES_PIVOT,
      at: "A3",
      values: ["Sales", { field: "Sales", function: "MAX", showAs: "runningTotalIn", baseField: "Month" }],
    };
    const answers = calculatedP({
      data: SOURCE,
      cells: [['=GETPIVOTDATA("Max of Sales",$A$3,"Region","East","Month",2)', '=GETPIVOTDATA("Sum of Sales",$A$3,"Region","East")']],
      pivots: [pivot],
    })[0];
    assert.equal(errorCodeOf(answers?.[0] ?? ""), "#N/A");
    assert.equal(answers?.[1], 30);
  });
});

const PROPERTY_SEED = Number(process.env["PIVOT_BASE_SEED"] ?? 14903);
const TRIALS = 30;
const CLOSE = 1e-9;
const FUNCTIONS = ["SUM", "COUNT", "MAX", "MIN"] as const;

function generatedSource(random: Random): (string | number)[][] {
  const length = 2 + Math.floor(random() * 14);
  const row = (): (string | number)[] => [
    pick(random, ["East", "West", "North"]),
    pick(random, [1, 2, 3, 4]),
    pick(random, ["Tea", "Coffee"]),
    1 + Math.floor(random() * 50),
  ];
  return [["Region", "Month", "Product", "Sales"], ...Array.from({ length }, row)];
}

const numberOr0 = (cell: CellValue | undefined): number => (typeof cell === "number" ? cell : 0);
const near = (actual: number, expected: number, scale: number): boolean => Math.abs(actual - expected) <= CLOSE * Math.max(1, scale);

interface GeneratedPivot {
  data: (string | number)[][];
  pivot: { source: string; at: string; rows: string[]; columns: string[]; values: { field: string; function: string }[] };
  firstBody: number;
  label: string;
}

function generatedPivot(random: Random): GeneratedPivot {
  const data = generatedSource(random);
  const columns = random() < 0.5 ? ["Product"] : [];
  const pivot = { source: `Data!A1:D${data.length}`, at: "A1", rows: ["Month"], columns, values: [{ field: "Sales", function: pick(random, FUNCTIONS) }] };
  return { data, pivot, firstBody: columns.length > 0 ? 3 : 1, label: `seed ${PROPERTY_SEED}: ${JSON.stringify({ pivot, data })}` };
}

function bodyShownAs(generated: GeneratedPivot, shownAs: Record<string, unknown>): CellValue[][] {
  const { data, pivot, firstBody } = generated;
  const values = [{ ...pivot.values[0], ...shownAs }];
  return calculatedP({ data, pivots: [{ ...pivot, values }] }).slice(firstBody, -1);
}

function assertRunEndsAtSum(line: CellValue[], run: CellValue[], label: string): void {
  const sum = line.reduce<number>((total, cell) => total + numberOr0(cell), 0);
  const lastShown = run.findLast((cell) => cell !== "");
  if (!line.some((cell) => typeof cell === "number")) assert.equal(lastShown, undefined, label);
  else assert.ok(typeof lastShown === "number" && near(lastShown, sum, sum), label);
}

// Only a line with a number in every item has a difference in every item after the first.
function assertDifferencesTelescope(line: CellValue[], differences: CellValue[], label: string): void {
  if (line.length === 0 || !line.every((cell) => typeof cell === "number")) return;
  assert.equal(differences[0], "", label);
  assert.ok(
    differences.slice(1).every((cell) => typeof cell === "number"),
    label,
  );
  const telescoped = differences.reduce<number>((total, cell) => total + numberOr0(cell), 0);
  const scale = line.reduce<number>((total, cell) => total + Math.abs(numberOr0(cell)), 0);
  assert.ok(near(telescoped, numberOr0(line.at(-1)) - numberOr0(line[0]), scale), label);
}

function checkGeneratedPivot(random: Random): void {
  const generated = generatedPivot(random);
  const plain = bodyShownAs(generated, {});
  const runs = bodyShownAs(generated, { showAs: "runningTotalIn", baseField: "Month" });
  const differences = bodyShownAs(generated, { showAs: "differenceFrom", baseField: "Month", baseItem: "(previous)" });
  const columnOf = (body: CellValue[][], col: number): CellValue[] => body.map((row) => row[col] ?? "");
  (plain[0] ?? []).slice(1).forEach((_, offset) => {
    const col = offset + 1;
    const label = `${generated.label} column ${col}`;
    assertRunEndsAtSum(columnOf(plain, col), columnOf(runs, col), label);
    assertDifferencesTelescope(columnOf(plain, col), columnOf(differences, col), label);
  });
}

describe(`over generated pivots (seed ${PROPERTY_SEED}; PIVOT_BASE_SEED reruns one)`, () => {
  it("a running total down a row field ends at its line's sum, and differences from (previous) add up to last less first", () => {
    forTrials(PROPERTY_SEED, TRIALS, checkGeneratedPivot);
  });
});
