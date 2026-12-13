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
    const rows: (string | number)[][] = [
      ["R", "C", "V"],
      ["a", "x", 1],
      ["b", "y", 2],
      ["c", "x", 3],
    ];
    const sheet = (shown: string): CellValue[][] => {
      const data = rows.map((row, r) =>
        [...row, "", r === 0 ? "=PIVOTBY(A1:A4,B1:B4,C1:C4,SUM,3,1,,1)" : "", "", "", "", "", r === 0 ? shown : ""].map((v) => ({ v })),
      );
      const [calculated] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
      return (calculated?.data ?? []).map((row) => row.slice(9));
    };
    ['=PIVOTSHOWAS(E1#,1,1,1,1,"runningTotalIn","R")', '=PIVOTSHOWAS(E1:H7,1,1,1,1,"runningTotalIn","R")'].forEach((formula) =>
      assert.deepEqual(
        sheet(formula)
          .slice(3, 6)
          .map((row) => row[1]),
        [1, "", 4],
        formula,
      ),
    );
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

  it("answers the error its table is, and #VALUE! for a malformed argument", () => {
    const answer = (formula: string): CellValue => spilledBeside(formula, SOURCE)[0]?.[0] ?? "";
    assert.equal(errorCodeOf(answer('=PIVOTSHOWAS(NA(),1,0,1,1,"runningTotalIn","Month")')), "#N/A");
    const groupBy = "GROUPBY(B1:B5,C1:C5,SUM,3,1)";
    [
      `=PIVOTSHOWAS(${groupBy},1,0,1,1,"percentOfRowTotal","Month")`,
      `=PIVOTSHOWAS(${groupBy},1,0,1,1,"differenceFrom","Month")`,
      `=PIVOTSHOWAS(${groupBy},0,0,1,1,"runningTotalIn","Month")`,
      `=PIVOTSHOWAS(${groupBy},1,0,1.5,1,"runningTotalIn","Month")`,
      `=PIVOTSHOWAS(${groupBy},1,-1,1,1,"runningTotalIn","Month")`,
      `=PIVOTSHOWAS(${groupBy},1,0,1,2,"runningTotalIn","Month")`,
      `=PIVOTSHOWAS(${groupBy},1,0,1,1,"runningTotalIn","Region")`,
      `=PIVOTSHOWAS(${groupBy},"x",0,1,1,"runningTotalIn","Month")`,
    ].forEach((formula) => assert.equal(errorCodeOf(answer(formula)), "#VALUE!", formula));
    [
      `=PIVOTSHOWAS(GROUPBY(B1:B5,C1:C5,SUM,3,1),1,0,2,1,"runningTotalIn","Month")`,
      `=PIVOTSHOWAS(GROUPBY(B1:B5,HSTACK(C1:C5,C1:C5),SUM,3,1),1,0,1,1,"runningTotalIn","Month")`,
      `=PIVOTSHOWAS(PIVOTBY(A1:A5,B1:B5,HSTACK(C1:C5,C1:C5),SUM,3,1,,1),1,1,3,1,"runningTotalIn","Month")`,
    ].forEach((formula) => assert.equal(errorCodeOf(answer(formula)), "#VALUE!", formula));
    assert.equal(errorCodeOf(answer(`=PIVOTSHOWAS(${groupBy},1,0,1,1,"runningTotalIn",1/0)`)), "#DIV/0!");
    assert.equal(errorCodeOf(answer(`=PIVOTSHOWAS(${groupBy},1,0,1,1,NA(),"Month")`)), "#N/A");
    assert.equal(errorCodeOf(answer(`=PIVOTSHOWAS(${groupBy},1,0,1,1,1/0,"Month")`)), "#DIV/0!");
    assert.equal(errorCodeOf(answer(`=PIVOTSHOWAS(${groupBy},1,0,1,1,"differenceFrom","Month",NA())`)), "#N/A");
  });
});

describe("a pivot with value fields shown against a base field", () => {
  const SALES_PIVOT = { source: "Data!A1:C5", at: "A1", rows: ["Region", "Month"] };

  it("draws each field its own way: as is, as a share, as a running total, as a difference", () => {
    const drawn = calculatedP({
      data: SOURCE,
      pivots: [
        {
          ...SALES_PIVOT,
          values: [
            "Sales",
            { field: "Sales", showAs: "percentOfGrandTotal" },
            { field: "Sales", showAs: "runningTotalIn", baseField: "Month" },
            { field: "Sales", function: "COUNT", showAs: "differenceFrom", baseField: "Region", baseItem: "East" },
          ],
        },
      ],
    });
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

describe(`over generated pivots (seed ${PROPERTY_SEED}; PIVOT_BASE_SEED reruns one)`, () => {
  it("a running total down a row field ends at its line's sum, and differences from (previous) add up to last less first", () => {
    forTrials(PROPERTY_SEED, TRIALS, (random) => {
      const data = generatedSource(random);
      const columns = random() < 0.5 ? ["Product"] : [];
      const pivot = { source: `Data!A1:D${data.length}`, at: "A1", rows: ["Month"], columns, values: [{ field: "Sales", function: pick(random, FUNCTIONS) }] };
      const label = `seed ${PROPERTY_SEED}: ${JSON.stringify({ pivot, data })}`;
      const shownAs = (value: Record<string, unknown>): CellValue[][] =>
        calculatedP({ data, pivots: [{ ...pivot, values: [{ ...pivot.values[0], ...value }] }] });
      const firstBody = columns.length > 0 ? 3 : 1;
      const plain = calculatedP({ data, pivots: [pivot] }).slice(firstBody, -1);
      const runs = shownAs({ showAs: "runningTotalIn", baseField: "Month" }).slice(firstBody, -1);
      const differences = shownAs({ showAs: "differenceFrom", baseField: "Month", baseItem: "(previous)" }).slice(firstBody, -1);
      (plain[0] ?? []).slice(1).forEach((_, offset) => {
        const col = offset + 1;
        const line = plain.map((row) => row[col]);
        const sum = line.reduce<number>((total, cell) => total + numberOr0(cell), 0);
        const lastShown = runs.map((row) => row[col]).findLast((cell) => cell !== "");
        const numbers = line.filter((cell) => typeof cell === "number");
        if (numbers.length === 0) assert.equal(lastShown, undefined, `${label} column ${col}`);
        else assert.ok(typeof lastShown === "number" && Math.abs(lastShown - sum) <= CLOSE * Math.max(1, sum), `${label} column ${col}`);
        const dense = numbers.length === line.length && line.length > 0;
        const telescoped = differences.reduce<number>((total, row) => total + numberOr0(row[col]), 0);
        assert.ok(!dense || Math.abs(telescoped - (numberOr0(line.at(-1)) - numberOr0(line[0]))) <= CLOSE * Math.max(1, sum), `${label} column ${col}`);
      });
    });
  });
});
