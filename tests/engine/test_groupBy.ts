// GROUPBY and PIVOTBY: grouping, the function argument, headers, totals, sorting and filtering, and
// properties against SUMIF and SUMIFS. Generated cases print their seed; rerun one with GROUP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { type CellValue } from "../../src/engine/index.ts";
import { grandTotalLabel, groupsOf } from "../../src/engine/functions/group-by-math.ts";
import { seededRandom } from "./seededRandom.ts";
import { spilledBeside } from "./formulaAnswers.ts";

const SALES: CellValue[][] = [
  ["Region", "Rep", "Sales"],
  ["East", "Ann", 10],
  ["West", "Bob", 20],
  ["east", "Cy", 5],
  ["North", "Ann", 7],
  ["West", "Ann", 1],
];

/** What `formula`, written a column beside `rows`, spills. */
function answer(formula: string, rows: CellValue[][] = SALES): CellValue[][] {
  return spilledBeside(formula, rows);
}

describe("GROUPBY", () => {
  it("aggregates each group, text keys without regard to case, sorted, with a Total row", () => {
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,SUM)"), [
      ["East", 15],
      ["North", 7],
      ["West", 21],
      ["Total", 43],
    ]);
  });

  it("left out, reads a header row when a value column's first cell is text and its second is not, and hides it", () => {
    assert.deepEqual(answer("=GROUPBY(A1:A6,C1:C6,SUM)")[0], ["East", 15]);
    assert.deepEqual(answer("=GROUPBY(A1:A6,C1:C6,SUM,3)")[0], ["Region", "Sales"]);
    assert.deepEqual(answer("=GROUPBY(A1:A6,C1:C6,SUM,1)")[0], ["East", 15]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,SUM,2)")[0], ["Row Field 1", "Value 1"]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,SUM,5)"), [["#VALUE!"]]);
  });

  it("takes a LAMBDA of one parameter, given each group's values; a name of no function is #NAME?, a LAMBDA it cannot call #VALUE!", () => {
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,LAMBDA(v,MAX(v)-MIN(v)))"), [
      ["East", 5],
      ["North", 0],
      ["West", 19],
      ["Total", 19],
    ]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,NOPE)"), [["#NAME?"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,(NOPE))"), [["#NAME?"]]);
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,(NOPE))"), [["#NAME?"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,(SUM))").at(-1), ["Total", 43]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,A2)"), [["#VALUE!"]], "a cell holding no error");
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,(VLOOKUP))"), [["#VALUE!"]], "a function it cannot call");
    assert.deepEqual(
      answer("=GROUPBY(A2:A3,B2:B3,A1)", [
        ["=NA()", ""],
        ["a", 1],
        ["b", 2],
      ]),
      [["#N/A"]],
      "a cell holding an error",
    );
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,LAMBDA(x,y,z,x))"), [["#VALUE!"]]);
  });

  it("totals as asked: none, a grand total (also by default, whatever the key columns), subtotals, at the top when negative", () => {
    assert.equal(answer("=GROUPBY(A2:A6,C2:C6,SUM,0,0)").length, 3);
    assert.equal(answer("=GROUPBY(A2:A6,C2:C6,SUM,0,2)").length, 4, "one key column has no subtotals");
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,SUM,0,-1)")[0], ["Total", 43]);
    assert.deepEqual(answer("=GROUPBY(A2:B6,C2:C6,SUM)").at(-1), ["Total", "", 43]);
    assert.deepEqual(answer("=GROUPBY(A2:B6,C2:C6,SUM,0,2)"), [
      ["East", "Ann", 10],
      ["east", "Cy", 5],
      ["East", "", 15],
      ["North", "Ann", 7],
      ["North", "", 7],
      ["West", "Ann", 1],
      ["West", "Bob", 20],
      ["West", "", 21],
      ["Grand Total", "", 43],
    ]);
    assert.deepEqual(answer("=GROUPBY(A2:B6,C2:C6,SUM,0,-2)").slice(0, 2), [
      ["Grand Total", "", 43],
      ["East", "", 15],
    ]);
  });

  it("labels the grand total Grand Total beside subtotal rows and Total alone, as Excel's recorded answers do", () => {
    // Mac Excel 365's answers, recorded by formulon (groupby.golden.json).
    assert.deepEqual(answer('=GROUPBY({"A","x";"A","y";"B","x"},{10;20;30},SUM,0,2)', [[""]]), [
      ["A", "x", 10],
      ["A", "y", 20],
      ["A", "", 30],
      ["B", "x", 30],
      ["B", "", 30],
      ["Grand Total", "", 60],
    ]);
    assert.deepEqual(answer('=GROUPBY({"x","b";"y","a";"x","a";"y","b"},{1;2;3;4},PERCENTOF,0,2)', [[""]]).at(-1), ["Grand Total", "", 1]);
    assert.deepEqual(answer('=GROUPBY({"a";"a";"b"},{1;2;3},SUM)', [[""]]).at(-1), ["Total", 6]);
    assert.deepEqual(answer('=GROUPBY({"b","y";"a","z";"a","y"},{1;2;3},SUM,0,1)', [[""]]).at(-1), ["Total", "", 6]);
    assert.deepEqual(answer('=GROUPBY({"a";"a";"b"},{1;2;3},SUM,0,2)', [[""]]).at(-1), ["Total", 6], "one key column has no subtotals");
  });

  it("chooses the grand total label from the subtotal levels laid out", () => {
    assert.equal(grandTotalLabel(0), "Total");
    assert.equal(grandTotalLabel(-1), "Total", "a depth past the key columns leaves no levels");
    assert.equal(grandTotalLabel(1), "Grand Total");
    assert.equal(grandTotalLabel(2), "Grand Total");
  });

  it("gives a subtotal for each prefix of the keys up to total_depth − 1", () => {
    const rows: CellValue[][] = [
      ["a", "x", "p", 1],
      ["a", "x", "q", 2],
      ["a", "y", "p", 4],
      ["b", "x", "p", 8],
    ];
    assert.deepEqual(answer("=GROUPBY(A1:C4,D1:D4,SUM,0)", rows).length, 4 + 1, "the default is a grand total alone");
    assert.deepEqual(answer("=GROUPBY(A1:C4,D1:D4,SUM,0,3)", rows), [
      ["a", "x", "p", 1],
      ["a", "x", "q", 2],
      ["a", "x", "", 3],
      ["a", "y", "p", 4],
      ["a", "y", "", 4],
      ["a", "", "", 7],
      ["b", "x", "p", 8],
      ["b", "x", "", 8],
      ["b", "", "", 8],
      ["Grand Total", "", "", 15],
    ]);
    assert.equal(answer("=GROUPBY(A1:C4,D1:D4,SUM,0,2)", rows).length, 4 + 2 + 1);
  });

  it("sorts by a column of the answer, descending when negative, and keeps the rows filter_array keeps", () => {
    assert.deepEqual(
      answer("=GROUPBY(A2:A6,C2:C6,SUM,0,1,-2)").map((row) => row[0]),
      ["West", "East", "North", "Total"],
    );
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,SUM,0,1,3)"), [["#VALUE!"]]);
    const withError: CellValue[][] = [
      ["=1/0", 1],
      ["b", 2],
      ["a", 3],
    ];
    ["1", "-1"].forEach((order) =>
      assert.equal(answer(`=GROUPBY(A1:A3,B1:B3,SUM,0,0,${order})`, withError).at(-1)?.[0], "#DIV/0!", `an error key sorts last at ${order}`),
    );
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,COUNT,0,1,1,C2:C6>5)"), [
      ["East", 1],
      ["North", 1],
      ["West", 1],
      ["Total", 3],
    ]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,SUM,0,1,1,C2:C4>5)"), [["#VALUE!"]]);
    // With a header row, filter_array runs alongside the fields, its own first row dropped too.
    assert.deepEqual(answer("=GROUPBY(A1:A6,C1:C6,SUM,3,1,1,{0;1;0;1;0;0})"), [
      ["Region", "Sales"],
      ["East", 15],
      ["Total", 15],
    ]);
    assert.deepEqual(answer("=PIVOTBY(A1:A6,B1:B6,C1:C6,SUM,3,0,1,0,1,{0;1;1;1;1;1})")[3], ["East", 10, "", 5]);
  });

  it("is #VALUE! for values of another height and for field_relationship, which is not supported", () => {
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C5,SUM)"), [["#VALUE!"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,SUM,0,1,1,,1)"), [["#VALUE!"]]);
  });
});

describe("PIVOTBY", () => {
  it("lays column keys across, row keys down, blank where no row has both, with Total rows and columns", () => {
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM)"), [
      ["", "Ann", "Bob", "Cy", "Total"],
      ["East", 10, "", 5, 15],
      ["North", 7, "", "", 7],
      ["West", 1, 20, "", 21],
      ["Total", 18, 20, 5, 43],
    ]);
  });

  it("drops the totals at 0, puts them first when negative, reads headers, and sorts descending when asked", () => {
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0,0,1,0)"), [
      ["", "Ann", "Bob", "Cy"],
      ["East", 10, "", 5],
      ["North", 7, "", ""],
      ["West", 1, 20, ""],
    ]);
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0,-1,-1,-1,-1)")[0], ["", "Total", "Cy", "Bob", "Ann"]);
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0,-1,-1,-1)")[1]?.[0], "Total");
    assert.deepEqual(answer("=PIVOTBY(A1:A6,B1:B6,C1:C6,COUNT)").at(-1), ["Total", 3, 1, 1, 5]);
  });

  it("sorts rows and columns by their totals with the index past the keys", () => {
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0,1,-2,1,-2)"), [
      ["", "Bob", "Ann", "Cy", "Total"],
      ["West", 20, 1, "", 21],
      ["East", "", 10, 5, 15],
      ["North", "", 7, "", 7],
      ["Total", 20, 18, 5, 43],
    ]);
  });

  // As Excel's recorded pivotby_fh2_nohdr and pivotby_fh3_hdr lay them out.
  it("names the fields above the answer in modes 2 (made up) and 3 (the header row's)", () => {
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,2)").slice(0, 3), [
      ["", "Column Field 1", "", "", ""],
      ["", "Ann", "Bob", "Cy", "Total"],
      ["Row Field 1", "Value 1", "Value 1", "Value 1", "Value 1"],
    ]);
    assert.deepEqual(answer("=PIVOTBY(A1:A6,B1:B6,C1:C6,SUM,3)").slice(0, 3), [
      ["", "Rep", "", "", ""],
      ["", "Ann", "Bob", "Cy", "Total"],
      ["Region", "Sales", "Sales", "Sales", "Sales"],
    ]);
  });

  // As Excel's recorded pivotby_multi_values_basic lays it out.
  it("lays several value columns side by side under each column key, the Total column's cells blank", () => {
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,B2:C6,COUNTA)"), [
      ["", "Ann", "Ann", "Bob", "Bob", "Cy", "Cy", "Total", "Total"],
      ["East", 1, 1, "", "", 1, 1, "", ""],
      ["North", 1, 1, "", "", "", "", "", ""],
      ["West", 1, 1, 1, 1, "", "", "", ""],
      ["Total", 3, 3, 1, 1, 1, 1, "", ""],
    ]);
  });

  // As Excel's recorded pivotby_row_subtotal_depth_two lays it out.
  it("adds subtotals for a depth past 1, the grand total then Grand Total", () => {
    const rows: CellValue[][] = [
      ["A", "x", "X", 10],
      ["A", "y", "Y", 20],
      ["B", "x", "X", 30],
    ];
    assert.deepEqual(answer("=PIVOTBY(A1:B3,C1:C3,D1:D3,SUM,0,2)", rows), [
      ["", "", "X", "Y", "Total"],
      ["A", "x", 10, "", 10],
      ["A", "y", "", 20, 20],
      ["A", "", 10, 20, 30],
      ["B", "x", 30, "", 30],
      ["B", "", 30, "", 30],
      ["Grand Total", "", 40, 20, 60],
    ]);
    assert.deepEqual(answer("=PIVOTBY(A1:B3,C1:C3,D1:D3,SUM,0,-2)", rows).slice(1, 4), [
      ["Grand Total", "", 40, 20, 60],
      ["A", "", 10, 20, 30],
      ["A", "x", 10, "", 10],
    ]);
  });

  it("is #VALUE! for a depth past the key columns, and for relative_to past 0–4; an error field_headers is that error", () => {
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0,2)"), [["#VALUE!"]]);
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0,1,1,-2)"), [["#VALUE!"]]);
    ["5", "-1", '"x"'].forEach((relativeTo) => assert.deepEqual(answer(`=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0,1,1,1,1,,${relativeTo})`), [["#VALUE!"]], relativeTo));
    ["0", "1", "4", "TRUE"].forEach((relativeTo) =>
      assert.deepEqual(answer(`=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0,1,1,1,1,,${relativeTo})`), answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,0)"), relativeTo),
    );
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,SUM,NA())"), [["#N/A"]]);
  });
});

describe("totals by month, as the README shows", () => {
  it("groups dates by their month end through MAP and EOMONTH", () => {
    const rows: CellValue[][] = [
      ["2024-01-05", 10],
      ["2024-01-20", 5],
      ["2024-02-03", 7],
    ];
    assert.deepEqual(answer("=GROUPBY(MAP(A1:A3,LAMBDA(d,EOMONTH(d,0))),B1:B3,SUM)", rows), [
      ["01/31/2024", 15],
      ["02/29/2024", 7],
      ["Total", 22],
    ]);
  });
});

describe("the rules", () => {
  it("groupsOf keeps first-appearance order and only the included rows", () => {
    assert.deepEqual(groupsOf([["b"], ["a"], ["B"]], [true, true, true]), [
      { key: ["b"], rows: [0, 2] },
      { key: ["a"], rows: [1] },
    ]);
    assert.deepEqual(groupsOf([["b"], ["a"]], [false, true]), [{ key: ["a"], rows: [1] }]);
  });
});

const baseSeed = Number(process.env.GROUP_SEED ?? Date.now() % 1_000_000);

describe(`properties over generated data (seed ${baseSeed})`, () => {
  it("GROUPBY with SUM is SUMIF for each key, and its Total is SUM; PIVOTBY's cells are SUMIFS", () => {
    const random = seededRandom(baseSeed);
    const keys = ["a", "b", "c"];
    const columns = ["x", "y"];
    Array.from({ length: 10 }).forEach(() => {
      const height = 2 + Math.floor(random() * 10);
      const rows: CellValue[][] = Array.from({ length: height }, () => [
        keys[Math.floor(random() * 3)] ?? "a",
        columns[Math.floor(random() * 2)] ?? "x",
        Math.round(random() * 50),
      ]);
      const label = `seed ${baseSeed}: ${JSON.stringify(rows)}`;
      const sumOf = (filter: (row: CellValue[]) => boolean): number => rows.filter(filter).reduce((sum, row) => sum + Number(row[2]), 0);
      const grouped = answer(`=GROUPBY(A1:A${height},C1:C${height},SUM,0)`, rows);
      grouped.slice(0, -1).forEach(([key, total]) =>
        assert.equal(
          total,
          sumOf((row) => row[0] === key),
          label,
        ),
      );
      assert.deepEqual(grouped.at(-1), ["Total", sumOf(() => true)], label);
      const pivot = answer(`=PIVOTBY(A1:A${height},B1:B${height},C1:C${height},SUM,0)`, rows);
      const header = pivot[0] ?? [];
      pivot.slice(1, -1).forEach((row) =>
        header.slice(1, -1).forEach((column, index) => {
          const matching = rows.filter((data) => data[0] === row[0] && data[1] === column);
          assert.equal(row[index + 1], matching.length === 0 ? "" : sumOf((data) => data[0] === row[0] && data[1] === column), label);
        }),
      );
    });
  });
});
