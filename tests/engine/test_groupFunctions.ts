// GROUPBY and PIVOTBY given a vector of functions (HSTACK / VSTACK): the rule reading the vector, the layouts,
// and the property that each function's part of the answer is the single-function answer. Generated cases
// print their seed; rerun one with GROUP_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/index.ts";
import { functionVector, stackGrid, writtenStack, type Grid } from "../../src/engine/functions/groupFunctions.ts";
import { isSpreadsheetErrorValue, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { functionLabel } from "../../src/engine/functions/groupByLabels.ts";
import { seededRandom, pick, type Random } from "./seededRandom.ts";
import { answer } from "./salesTable.ts";
import type { StoredCellValue } from "../../src/engine/types.ts";

const leaf = (text: string): Grid<string> =>
  /^[A-Z]+$/.test(text) ? [[{ kind: "function", fn: text, text }]] : [[{ kind: "label", cell: text.replaceAll('"', "") }]];
const vectorOf = (text: string) => {
  const stack = writtenStack(text);
  assert.ok(stack, text);
  const grid = stackGrid(stack, leaf);
  return isSpreadsheetErrorValue(grid) ? grid : functionVector(grid);
};

describe("the rule — reading a vector of functions", () => {
  it("reads HSTACK and VSTACK, nested, bracketed, any case; anything else is no stack", () => {
    assert.deepEqual(writtenStack("HSTACK(SUM, AVERAGE)"), { down: false, parts: ["SUM", "AVERAGE"] });
    assert.deepEqual(writtenStack("(vstack(SUM,hstack(A,B)))"), { down: true, parts: ["SUM", { down: false, parts: ["A", "B"] }] });
    ["SUM", "HSTACK(SUM)+HSTACK(MAX)", "LAMBDA(x,HSTACK(x))", "HSTACKS(SUM)", "", 'HSTACK(")"'].forEach((text) => assert.equal(writtenStack(text), null, text));
  });

  it("a row of functions is across, a column down, each beside one line of as many labels", () => {
    assert.deepEqual(vectorOf("HSTACK(SUM,MAX)"), { functions: ["SUM", "MAX"], texts: ["SUM", "MAX"], down: false, labels: null });
    assert.deepEqual(vectorOf("VSTACK(SUM,MAX)"), { functions: ["SUM", "MAX"], texts: ["SUM", "MAX"], down: true, labels: null });
    assert.deepEqual(vectorOf('VSTACK(HSTACK(SUM,MAX),HSTACK("s","m"))'), {
      functions: ["SUM", "MAX"],
      texts: ["SUM", "MAX"],
      down: false,
      labels: ["s", "m"],
    });
    assert.deepEqual(vectorOf('HSTACK(VSTACK("s","m"),VSTACK(SUM,MAX))'), { functions: ["SUM", "MAX"], texts: ["SUM", "MAX"], down: true, labels: ["s", "m"] });
    assert.deepEqual(vectorOf("HSTACK(SUM)"), { functions: ["SUM"], texts: ["SUM"], down: false, labels: null });
  });

  it("is #VALUE! for a grid of functions, labels not as many as the functions, a line of mixed items, or ragged parts", () => {
    [
      "HSTACK(VSTACK(SUM,MAX),VSTACK(MIN,AVERAGE))",
      'VSTACK(HSTACK(SUM,MAX),HSTACK("a","b","c"))',
      'HSTACK("a","b")',
      'VSTACK(HSTACK(SUM,"a"),HSTACK(MAX,MIN))',
      'VSTACK(HSTACK(SUM,MAX),"a","b")',
      'VSTACK(HSTACK(SUM,MAX),HSTACK("a","b"),HSTACK("c","d"))',
      'HSTACK(VSTACK(SUM,MAX),"a")',
    ].forEach((text) => assert.deepEqual(vectorOf(text), VALUE_ERROR, text));
  });

  it("labels a function by its name in capitals, a LAMBDA as LAMBDA", () => {
    assert.equal(functionLabel("sum"), "SUM");
    assert.equal(functionLabel("(PERCENTOF)"), "PERCENTOF");
    assert.equal(functionLabel("LAMBDA(x,MAX(x))"), "LAMBDA");
  });
});

describe("GROUPBY with several functions", () => {
  it("across: a row of function names over the aggregates (pandas agg(['sum','mean']) for the numbers)", () => {
    const keysAndValues: StoredCellValue[][] = [
      ["a", 2],
      ["b", 3],
      ["a", 4],
      ["b", 5],
      ["a", 6],
    ];
    assert.deepEqual(answer("=GROUPBY(A1:A5,B1:B5,HSTACK(SUM,AVERAGE))", keysAndValues), [
      ["", "SUM", "AVERAGE"],
      ["a", 12, 4],
      ["b", 8, 4],
      ["合計", 20, 4],
    ]);
  });

  it("down: a row per function with its name after the keys, totals too", () => {
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,VSTACK(SUM,COUNT))"), [
      ["East", "SUM", 15],
      ["East", "COUNT", 2],
      ["North", "SUM", 7],
      ["North", "COUNT", 1],
      ["West", "SUM", 21],
      ["West", "COUNT", 2],
      ["合計", "SUM", 43],
      ["合計", "COUNT", 5],
    ]);
  });

  it("shown field headers go below the function names across, and beside a blank over the label column down", () => {
    assert.deepEqual(answer("=GROUPBY(A1:A6,C1:C6,HSTACK(SUM,COUNT),3)").slice(0, 2), [
      ["", "SUM", "COUNT"],
      ["Region", "Sales", "Sales"],
    ]);
    assert.deepEqual(answer("=GROUPBY(A1:A6,C1:C6,VSTACK(SUM,COUNT),3)")[0], ["Region", "", "Sales"]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM,COUNT),2)").slice(0, 2), [
      ["", "SUM", "COUNT"],
      ["行フィールド 1", "値 1", "値 1"],
    ]);
  });

  it("several value columns across: each function over every value column in turn", () => {
    assert.deepEqual(answer("=GROUPBY(A2:A6,HSTACK(C2:C6,C2:C6*10),HSTACK(SUM,MAX))").slice(0, 2), [
      ["", "SUM", "SUM", "MAX", "MAX"],
      ["East", 15, 150, 10, 100],
    ]);
  });
});

describe("GROUPBY with several functions", () => {
  it("takes given labels, a LAMBDA (labelled LAMBDA) and PERCENTOF, and sorts by any column of the answer", () => {
    assert.deepEqual(answer('=GROUPBY(A2:A6,C2:C6,VSTACK(HSTACK(SUM,AVERAGE),{"Total","Mean"}),0,0)'), [
      ["", "Total", "Mean"],
      ["East", 15, 7.5],
      ["North", 7, 7],
      ["West", 21, 10.5],
    ]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM,LAMBDA(x,MAX(x)),PERCENTOF),0,1,-3)"), [
      ["", "SUM", "LAMBDA", "PERCENTOF"],
      ["West", 21, 20, 21 / 43],
      ["East", 15, 10, 15 / 43],
      ["North", 7, 7, 7 / 43],
      ["合計", 43, 20, 1],
    ]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,VSTACK(HSTACK(SUM,MAX),A1:B1),0,0)")[0], ["", "Region", "Rep"], "labels from cells");
    assert.deepEqual(answer('=GROUPBY(A2:A6,C2:C6,HSTACK(VSTACK(SUM,MAX),{"s";"m"}),0,0,2)').slice(0, 2), [
      ["North", "s", 7],
      ["North", "m", 7],
    ]);
  });

  it("answers what the function argument answers for a bad function, and #VALUE! for a vector it cannot lay out", () => {
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM,NOPE))"), [["#NAME?"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM,VLOOKUP))"), [["#VALUE!"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM,1/0))"), answer("=GROUPBY(A2:A6,C2:C6,1/0)"), "a value holding an error");
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM,LAMBDA(x,y,z,x)))"), [["#VALUE!"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM,))"), [["#VALUE!"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(VSTACK(SUM,MAX),VSTACK(MIN,COUNT)))"), [["#VALUE!"]]);
    assert.deepEqual(answer('=GROUPBY(A2:A6,C2:C6,VSTACK(HSTACK(SUM,AVERAGE),{"a","b","c"}))'), [["#VALUE!"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM,MAX),0,1,4)"), [["#VALUE!"]], "a sort column past the answer");
  });

  it("a one-function vector is that function; a function value elsewhere is still #VALUE!", () => {
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,HSTACK(SUM))"), answer("=GROUPBY(A2:A6,C2:C6,SUM)"));
    assert.deepEqual(answer("=HSTACK(SUM,MAX)"), [["#VALUE!"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,SUM,0,1,HSTACK(SUM))"), [["#VALUE!"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,IF(TRUE,HSTACK(SUM,MAX)))"), [["#VALUE!"]], "a stack not written as the argument");
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,(HSTACK(SUM,MAX)+1))"), [["#VALUE!"]]);
    assert.deepEqual(answer("=GROUPBY(A2:A6,C2:C6,((VSTACK(SUM,(MAX)))))"), answer("=GROUPBY(A2:A6,C2:C6,VSTACK(SUM,MAX))"), "brackets around it");
  });
});

describe("PIVOTBY with several functions", () => {
  it("across: each column key spans the functions, named in a row under the keys", () => {
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,HSTACK(SUM,COUNT),0,1,,0)"), [
      ["", "Ann", "Ann", "Bob", "Bob", "Cy", "Cy"],
      ["", "SUM", "COUNT", "SUM", "COUNT", "SUM", "COUNT"],
      ["East", 10, 1, "", "", 5, 1],
      ["North", 7, 1, "", "", "", ""],
      ["West", 1, 1, 20, 1, "", ""],
      ["合計", 18, 3, 20, 1, 5, 1],
    ]);
  });

  it("down: a row per function after the row keys; with field headers the field names move over", () => {
    assert.deepEqual(answer("=PIVOTBY(A2:A6,B2:B6,C2:C6,VSTACK(SUM,COUNT),0,0)").slice(0, 3), [
      ["", "", "Ann", "Bob", "Cy", "合計"],
      ["East", "SUM", 10, "", 5, 15],
      ["East", "COUNT", 1, "", 1, 2],
    ]);
    assert.deepEqual(answer("=PIVOTBY(A1:A6,B1:B6,C1:C6,VSTACK(SUM,COUNT),3)").slice(0, 3), [
      ["", "", "Rep", "", "", ""],
      ["", "", "Ann", "Bob", "Cy", "合計"],
      ["Region", "", "Sales", "Sales", "Sales", "Sales"],
    ]);
    assert.deepEqual(answer("=PIVOTBY(A1:A6,B1:B6,C1:C6,HSTACK(SUM,COUNT),3)").slice(0, 4), [
      ["", "Rep", "", "", "", "", "", "", ""],
      ["", "Ann", "Ann", "Bob", "Bob", "Cy", "Cy", "合計", "合計"],
      ["", "SUM", "COUNT", "SUM", "COUNT", "SUM", "COUNT", "SUM", "COUNT"],
      ["Region", "Sales", "Sales", "Sales", "Sales", "Sales", "Sales", "Sales", "Sales"],
    ]);
  });
});

// The property: each function's part of a multi-function answer is the single-function answer.
const baseSeed = Number(process.env["GROUP_SEED"] ?? Date.now() % 1_000_000);
const FUNCTIONS = ["SUM", "AVERAGE", "COUNT", "MAX", "MIN", "COUNTA", "PERCENTOF", "LAMBDA(x,SUM(x)*2)"];
const CASES = 12;
const MAX_HEIGHT = 9;

function generatedRows(random: Random): StoredCellValue[][] {
  const height = 2 + Math.floor(random() * MAX_HEIGHT);
  return Array.from({ length: height }, () => [
    pick(random, ["a", "b", "c"]),
    pick(random, ["x", "y"]),
    Math.round(random() * 50),
    pick(random, [1, 2, "", "t"]),
  ]);
}

/** Each row's first `lead` cells, then the `part`th of each run of `count` blocks `blockWidth` wide. */
const blockOf = (table: CellValue[][], lead: number, blockWidth: number, count: number, part: number): CellValue[][] =>
  table.map((row) => [
    ...row.slice(0, lead),
    ...row.slice(lead).flatMap((_, at) => (Math.floor(at / blockWidth) % count === part ? [row[lead + at] ?? ""] : [])),
  ]);

/** The down answer without its label column at `lead`, and only the body rows of the `part`th function. */
function lineOf(table: CellValue[][], lead: number, count: number, part: number, headerRows: number): CellValue[][] {
  const unlabelled = table.map((row) => row.toSpliced(lead, 1));
  return [...unlabelled.slice(0, headerRows), ...unlabelled.slice(headerRows).filter((_, at) => at % count === part)];
}

describe(`properties over generated data (seed ${baseSeed})`, () => {
  it("GROUPBY and PIVOTBY: each function's columns across, and rows down, are the single-function answer", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const rows = generatedRows(random);
      const end = rows.length;
      const functions = Array.from({ length: 2 + Math.floor(random() * 2) }, () => pick(random, FUNCTIONS));
      const valueColumns = pick(random, [`C1:C${end}`, `C1:D${end}`]);
      const valueWidth = valueColumns.startsWith("C1:D") ? 2 : 1;
      const options = pick(random, [",0", ",0,0", ",0,-1", ",0,1,-1"]);
      const label = `seed ${baseSeed}: ${JSON.stringify(rows)} ${functions.join(";")} ${valueColumns}${options}`;
      const across = answer(`=GROUPBY(A1:A${end},${valueColumns},HSTACK(${functions.join(",")})${options})`, rows);
      const down = answer(`=GROUPBY(A1:A${end},${valueColumns},VSTACK(${functions.join(",")})${options})`, rows);
      const pivotAcross = answer(`=PIVOTBY(A1:A${end},B1:B${end},${valueColumns},HSTACK(${functions.join(",")}),0)`, rows);
      const pivotDown = answer(`=PIVOTBY(A1:A${end},B1:B${end},${valueColumns},VSTACK(${functions.join(",")}),0)`, rows);
      functions.forEach((fn, part) => {
        const single = answer(`=GROUPBY(A1:A${end},${valueColumns},${fn}${options})`, rows);
        assert.deepEqual(blockOf(across.slice(1), 1, valueWidth, functions.length, part), single, `across ${part} ${label}`);
        assert.deepEqual(lineOf(down, 1, functions.length, part, 0), single, `down ${part} ${label}`);
        const pivot = answer(`=PIVOTBY(A1:A${end},B1:B${end},${valueColumns},${fn},0)`, rows);
        const withoutFunctionRow = pivotAcross.toSpliced(1, 1);
        assert.deepEqual(blockOf(withoutFunctionRow, 1, valueWidth, functions.length, part), pivot, `pivot across ${part} ${label}`);
        assert.deepEqual(lineOf(pivotDown, 1, functions.length, part, 1), pivot, `pivot down ${part} ${label}`);
      });
    });
  });
});
