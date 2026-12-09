// GROUPBY and PIVOTBY with a function of two parameters (PERCENTOF, LAMBDA(x,y,…)): it is given a group's
// values and the values they are a share of. Recorded answers: formulon oracle, Excel 365 Mac en-US,
// groupby.golden.json and pivotby.golden.json (cases groupby_percentof_* and pivotby_percentof_*).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { groupByTable } from "../../src/engine/functions/group-by-math.ts";
import { singleFunction } from "../../src/engine/functions/groupFunctionLayout.ts";
import { pivotTable } from "../../src/engine/functions/pivotLayout.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const alone = (formula: string): CellValue[][] => spilledBeside(formula, [[""]]);

describe("GROUPBY with PERCENTOF — the recorded answers", () => {
  const shares = [
    ["a", 2 / 3],
    ["b", 1 / 3],
    ["合計", 1],
  ];

  it("gives each group its share of all the values, by name or as a LAMBDA", () => {
    assert.deepEqual(alone('=GROUPBY({"a";"b";"a"},{1;2;3},PERCENTOF,0,1)'), shares);
    assert.deepEqual(alone('=GROUPBY({"a";"b";"a"},{1;2;3},LAMBDA(x,y,PERCENTOF(x,y)),0,1)'), shares);
  });

  // Excel labels the last row "総計" when there are subtotals; only its share is compared here.
  it("makes subtotals shares of the grand total too", () => {
    const table = alone('=GROUPBY({"x","b";"y","a";"x","a";"y","b"},{1;2;3;4},PERCENTOF,0,2)');
    assert.deepEqual(table.slice(0, -1), [
      ["x", "a", 0.3],
      ["x", "b", 0.1],
      ["x", "", 0.4],
      ["y", "a", 0.2],
      ["y", "b", 0.4],
      ["y", "", 0.6],
    ]);
    assert.deepEqual(table.at(-1)?.slice(1), ["", 1]);
  });

  it("leaves the filtered-out rows out of the whole", () => {
    assert.deepEqual(alone('=GROUPBY({"a";"b";"a";"c"},{1;2;3;4},PERCENTOF,0,1,,{TRUE;TRUE;TRUE;FALSE})'), shares);
  });

  it("reads ranges", () => {
    const rows: StoredCellValue[][] = [
      ["a", 1],
      ["a", 2],
      ["b", 3],
      ["b", 4],
      ["c", 5],
      ["c", 6],
    ];
    assert.deepEqual(spilledBeside("=GROUPBY(A1:A6,B1:B6,PERCENTOF)", rows), [
      ["a", 3 / 21],
      ["b", 7 / 21],
      ["c", 11 / 21],
      ["合計", 1],
    ]);
  });
});

describe("PIVOTBY with PERCENTOF — the recorded answers", () => {
  const table = [
    ["", "p", "q", "合計"],
    ["a", 1 / 3, 1, 2 / 3],
    ["b", 2 / 3, "", 1 / 3],
    ["合計", 1, 1, 1],
  ];

  it("gives each cell its share of its column, the Total column a share of the grand total", () => {
    assert.deepEqual(alone('=PIVOTBY({"a";"b";"a"},{"p";"p";"q"},{1;2;3},PERCENTOF)'), table);
    assert.deepEqual(alone('=PIVOTBY({"a";"b";"a"},{"p";"p";"q"},{1;2;3},LAMBDA(x,y,PERCENTOF(x,y)))'), table);
  });
});

describe("a function of one parameter is still given one argument", () => {
  // Excel records IF's cell as #VALUE!: IF answers a table, and a table is #VALUE! there (groupCell.ts).
  it("gives IF a group's values, and its table answer is #VALUE!", () => {
    assert.deepEqual(alone("=GROUPBY({1;2},{3;4},IF,0,0)"), [
      [1, "#VALUE!"],
      [2, "#VALUE!"],
    ]);
  });

  it("adds up each group alone with SUM, though SUM takes two as well", () => {
    assert.deepEqual(alone('=GROUPBY({"A";"B";"A"},{10;20;30},SUM,0,0)'), [
      ["A", 40],
      ["B", 20],
    ]);
  });
});

describe("what still answers an error", () => {
  it("is #VALUE! for a LAMBDA of three parameters or none", () => {
    assert.deepEqual(alone('=GROUPBY({"a";"b"},{1;2},LAMBDA(x,y,z,x+y+z))'), [["#VALUE!"]]);
    assert.deepEqual(alone('=PIVOTBY({"a";"b"},{"p";"q"},{1;2},LAMBDA(1))'), [["#VALUE!"]]);
  });

  it("is #DIV/0! in each cell when the whole adds up to 0", () => {
    assert.deepEqual(alone('=GROUPBY({"a";"b"},{1;-1},PERCENTOF,0,0)'), [
      ["a", "#DIV/0!"],
      ["b", "#DIV/0!"],
    ]);
  });

  it("is #VALUE! where a two-parameter LAMBDA answers a table", () => {
    assert.deepEqual(alone('=GROUPBY({"a";"b"},{1;2},LAMBDA(x,y,y),0,0)'), [
      ["a", "#VALUE!"],
      ["b", "#VALUE!"],
    ]);
  });

  it("gives PIVOTBY's cells their row's share for relative_to 1, and keeps ROLLING's function of two unsupported", () => {
    assert.deepEqual(alone('=PIVOTBY({"a";"b";"a"},{"p";"q";"q"},{1;2;3},PERCENTOF,0,1,,1,,,1)'), [
      ["", "p", "q", "合計"],
      ["a", 0.25, 0.75, 1],
      ["b", "", 1, 1],
      ["合計", 1 / 6, 5 / 6, 1],
    ]);
    assert.deepEqual(alone("=ROLLING({1,2,3},2,PERCENTOF)"), [["#VALUE!"]]);
  });
});

// The aggregate writes what it was given, so each cell shows its part and its whole.
const sumOf = (cells: CellArray): number => cells.flat().reduce<number>((sum, cell) => sum + Number(cell), 0);
const partOfWhole = (values: CellArray, whole: CellArray): CellValue => `${sumOf(values)}/${sumOf(whole)}`;

describe("the rule — which values are the whole", () => {
  const keys = [["a"], ["b"], ["a"], ["c"]];
  const values = [[1], [2], [4], [8]];

  it("in GROUPBY, all included rows for every group, subtotal and total", () => {
    const table = groupByTable(
      { keys, values, included: [true, true, true, false], functions: singleFunction(partOfWhole) },
      {
        headers: [],
        totalDepth: 1,
        sortPlan: { keyOrders: [1], valueColumn: null, valueOrder: 1, named: [] },
        relationship: "hierarchy",
      },
    );
    assert.deepEqual(table, [
      ["a", "5/7"],
      ["b", "2/7"],
      ["合計", "7/7"],
    ]);
  });

  it("in PIVOTBY, the cell's column, and all included rows for the Total column", () => {
    const columns = [["p"], ["p"], ["q"], ["q"]];
    const ascending = { keyOrders: [1], valueColumn: null, valueOrder: 1, named: [] };
    const data = { rowKeys: keys, columnKeys: columns, values, included: [true, true, true, true], functions: singleFunction(partOfWhole) };
    const table = pivotTable(data, { rowDepth: 1, columnDepth: 1, rowPlan: ascending, columnPlan: ascending, labels: null, relativeTo: 0 });
    assert.deepEqual(table, [
      ["", "p", "q", "合計"],
      ["a", "1/3", "4/12", "5/15"],
      ["b", "2/3", "", "2/15"],
      ["c", "", "8/12", "8/15"],
      ["合計", "3/3", "12/12", "15/15"],
    ]);
  });
});
