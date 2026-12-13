// DROPDUPLICATES and MELT against pandas, each rule both ways, and properties that hold for any table.
// Rerun a generated case with TABLE_RESHAPE_SEED=<seed>.
//
// The expected values come from pandas 3.0.5:
//   python3 -c "import pandas as pd, numpy as np;
//     df=pd.DataFrame({'k':['a','b','a','c','b','a'],'v':[1,2,1,3,9,4]});
//     [print(df.drop_duplicates(keep=k).values.tolist(), df.drop_duplicates(subset=['k'], keep=k).values.tolist())
//      for k in ['first','last',False]];
//     print(pd.DataFrame({'k':['A','a',1,'1']}).drop_duplicates().values.tolist());
//     w=pd.DataFrame({'id':['x','y'],'name':['p','q'],'jan':[1,2],'feb':[3,np.nan]});
//     print(pd.melt(w, id_vars=['id']).values.tolist());
//     m=pd.melt(w, id_vars=['id','name'], var_name='month', value_name='sales'); print(list(m.columns), m.values.tolist());
//     print(pd.melt(w[['jan','feb']]).values.tolist());
//     print(pd.melt(pd.DataFrame([[1,2,3]],columns=['a','a','b']), id_vars=['b']).values.tolist())"
// and pd.melt raises ValueError for id_vars=['a'] there, and for value_name='b' or 'a' on columns ['a','b'].
// NaN is a blank cell here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { KEEP_CHOICES, isKeepChoice, melted, withoutDuplicates } from "../../src/engine/functions/table-reshape-math.ts";
import { CALC_ERROR, DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const ROWS: StoredCellValue[][] = [
  ["a", 1],
  ["b", 2],
  ["a", 1],
  ["c", 3],
  ["b", 9],
  ["a", 4],
];
const BOTH = [0, 1];
const KEY = [0];

describe("DROPDUPLICATES", () => {
  it("answers pandas' drop_duplicates on every column, keeping first, last or none", () => {
    assert.deepEqual(withoutDuplicates(ROWS, BOTH, "first"), [
      ["a", 1],
      ["b", 2],
      ["c", 3],
      ["b", 9],
      ["a", 4],
    ]);
    assert.deepEqual(withoutDuplicates(ROWS, BOTH, "last"), [
      ["b", 2],
      ["a", 1],
      ["c", 3],
      ["b", 9],
      ["a", 4],
    ]);
    assert.deepEqual(withoutDuplicates(ROWS, BOTH, "none"), [
      ["b", 2],
      ["c", 3],
      ["b", 9],
      ["a", 4],
    ]);
  });

  it("answers pandas' drop_duplicates on a subset of columns", () => {
    assert.deepEqual(withoutDuplicates(ROWS, KEY, "first"), [
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
    assert.deepEqual(withoutDuplicates(ROWS, KEY, "last"), [
      ["c", 3],
      ["b", 9],
      ["a", 4],
    ]);
    assert.deepEqual(withoutDuplicates(ROWS, KEY, "none"), [["c", 3]]);
  });

  it("compares text by case and keeps a number apart from text, as pandas does, unlike UNIQUE", () => {
    assert.deepEqual(withoutDuplicates([["A"], ["a"], [1], ["1"]], KEY, "first"), [["A"], ["a"], [1], ["1"]]);
    assert.deepEqual(withoutDuplicates([[true], ["TRUE"], [true]], KEY, "first"), [[true], ["TRUE"]]);
    assert.deepEqual(withoutDuplicates([[true], [1], [1]], KEY, "first"), [[true], [1]], "a logical is not a number, where pandas finds True == 1");
  });

  it("treats blanks alike and errors of one kind alike", () => {
    assert.deepEqual(withoutDuplicates([[""], [DIV_ZERO_ERROR], [""], [DIV_ZERO_ERROR]], KEY, "first"), [[""], [DIV_ZERO_ERROR]]);
  });
});

describe("DROPDUPLICATES", () => {
  it("is #CALC! when no row is kept", () => {
    assert.equal(withoutDuplicates([["a"], ["a"]], KEY, "none"), CALC_ERROR);
  });

  it("knows its keep choices and no others", () => {
    assert.ok(KEEP_CHOICES.every(isKeepChoice));
    ["", "First", "all", "false"].forEach((name) => assert.equal(isKeepChoice(name), false, name));
  });

  it("reads its arguments in a sheet: columns, keep in any case or FALSE, and a header row", () => {
    const sheet: StoredCellValue[][] = [["k", "v"], ...ROWS];
    assert.deepEqual(spilledBeside("=DROPDUPLICATES(A2:B7,1)", sheet), [
      ["a", 1],
      ["b", 2],
      ["c", 3],
    ]);
    assert.deepEqual(spilledBeside('=DROPDUPLICATES(A2:B7,{1},"LAST")', sheet), [
      ["c", 3],
      ["b", 9],
      ["a", 4],
    ]);
    assert.deepEqual(spilledBeside("=DROPDUPLICATES(A1:B7,1,FALSE,TRUE)", sheet), [
      ["k", "v"],
      ["c", 3],
    ]);
    assert.deepEqual(spilledBeside('=DROPDUPLICATES(A1:A3,,"none",TRUE)', [["k"], ["a"], ["a"]]), [["k"]]);
  });

  it("is #VALUE! for a column outside the table or not whole, and for an unknown keep", () => {
    [["=DROPDUPLICATES(A1:B2,3)"], ["=DROPDUPLICATES(A1:B2,0)"], ["=DROPDUPLICATES(A1:B2,1.5)"], ['=DROPDUPLICATES(A1:B2,1,"all")']].forEach(([formula]) =>
      assert.deepEqual(
        spilledBeside(formula ?? "", [
          ["a", 1],
          ["a", 1],
        ]),
        [["#VALUE!"]],
        formula,
      ),
    );
  });
});

/** HEADER and BODY melted with id and name kept, the rest named month and sales. */
const MELTED_BY_TWO_IDS = [
  ["id", "name", "month", "sales"],
  ["x", "p", "jan", 1],
  ["y", "q", "jan", 2],
  ["x", "p", "feb", 3],
  ["y", "q", "feb", ""],
];

const HEADER = ["id", "name", "jan", "feb"];
const BODY: StoredCellValue[][] = [
  ["x", "p", 1, 3],
  ["y", "q", 2, ""],
];

describe("MELT", () => {
  it("answers pandas' melt with one id column and the default names", () => {
    assert.deepEqual(melted(HEADER, BODY, [0], { variable: "variable", value: "value" }), [
      ["id", "variable", "value"],
      ["x", "name", "p"],
      ["y", "name", "q"],
      ["x", "jan", 1],
      ["y", "jan", 2],
      ["x", "feb", 3],
      ["y", "feb", ""],
    ]);
  });

  it("answers pandas' melt with two id columns and its own names, and with no id column", () => {
    assert.deepEqual(melted(HEADER, BODY, [0, 1], { variable: "month", value: "sales" }), MELTED_BY_TWO_IDS);
    assert.deepEqual(
      melted(
        ["jan", "feb"],
        [
          [1, 3],
          [2, ""],
        ],
        [],
        { variable: "variable", value: "value" },
      ),
      [
        ["variable", "value"],
        ["jan", 1],
        ["jan", 2],
        ["feb", 3],
        ["feb", ""],
      ],
    );
  });

  it("answers the header row alone when every column is an id", () => {
    assert.deepEqual(melted(["a"], [[1]], [0], { variable: "v", value: "w" }), [["a", "v", "w"]]);
  });

  it("reads its id columns as a count or as headers in a sheet", () => {
    const sheet: StoredCellValue[][] = [HEADER, ...BODY];
    assert.deepEqual(spilledBeside('=MELT(A1:D3,2,"month","sales")', sheet), MELTED_BY_TWO_IDS);
    assert.deepEqual(spilledBeside('=MELT(A1:D3,{"id","name"},"month","sales")', sheet), MELTED_BY_TWO_IDS);
    assert.deepEqual(spilledBeside('=MELT(A1:D3,"id")', sheet)[0], ["id", "variable", "value"]);
  });
});

describe("MELT", () => {
  it("is #VALUE! for a count past the width, a fraction, or a header that is not there", () => {
    ["=MELT(A1:D3,5)", "=MELT(A1:D3,1.5)", '=MELT(A1:D3,"nope")'].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, [HEADER, ...BODY]), [["#VALUE!"]], formula),
    );
  });

  it("is #VALUE! where pandas raises: a duplicated id header, an id named twice, a value_name already a header", () => {
    assert.deepEqual(
      spilledBeside('=MELT(A1:C2,"a")', [
        ["a", "a", "b"],
        [1, 2, 3],
      ]),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilledBeside('=MELT(A1:C2,"b")', [
        ["a", "a", "b"],
        [1, 2, 3],
      ])[0],
      ["b", "variable", "value"],
    );
    assert.deepEqual(
      spilledBeside('=MELT(A1:B2,{"a","a"})', [
        ["a", "b"],
        [1, 2],
      ]),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilledBeside('=MELT(A1:B2,"a","variable","b")', [
        ["a", "b"],
        [1, 2],
      ]),
      [["#VALUE!"]],
    );
    assert.deepEqual(
      spilledBeside('=MELT(A1:B2,"a","variable","a")', [
        ["a", "b"],
        [1, 2],
      ]),
      [["#VALUE!"]],
    );
  });
});

const baseSeed = Number(process.env["TABLE_RESHAPE_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const TALLEST = 12;
const WIDEST = 4;

function generatedTable(random: () => number): CellArray {
  const [height, width] = [1 + Math.floor(random() * TALLEST), 1 + Math.floor(random() * WIDEST)];
  const cell = (): CellValue => [1, 2, "a", "A", "", true][Math.floor(random() * 6)] ?? "";
  return Array.from({ length: height }, () => Array.from({ length: width }, cell));
}

const key = (row: readonly CellValue[]): string => JSON.stringify(row.map((cell) => `${typeof cell}:${String(cell)}`));

describe(`for generated tables (seed ${baseSeed})`, () => {
  it("DROPDUPLICATES keeps rows in order, each key once (first, last) or keys seen once (none)", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const rows = generatedTable(random);
      const counts = rows.reduce((tally, row) => tally.set(key(row), (tally.get(key(row)) ?? 0) + 1), new Map<string, number>());
      const columns = Array.from({ length: rows[0]?.length ?? 0 }, (_, column) => column);
      const first = withoutDuplicates(rows, columns, "first");
      const last = withoutDuplicates(rows, columns, "last");
      const none = withoutDuplicates(rows, columns, "none");
      assert.ok(Array.isArray(first) && Array.isArray(last), `seed ${baseSeed}`);
      assert.equal(first.length, counts.size, `seed ${baseSeed}`);
      assert.deepEqual(new Set(last.map(key)), new Set(first.map(key)), `seed ${baseSeed}`);
      const once = rows.filter((row) => counts.get(key(row)) === 1);
      assert.deepEqual(none, once.length === 0 ? CALC_ERROR : once, `seed ${baseSeed}`);
    });
  });

  it("MELT stacks every value cell exactly once, beside its row's ids", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const [header = [], ...body] = generatedTable(random);
      const idCount = Math.floor(random() * (header.length + 1));
      const ids = Array.from({ length: idCount }, (_, column) => column);
      const [, ...long] = melted(header, body, ids, { variable: "variable", value: "value" });
      assert.equal(long.length, body.length * (header.length - idCount), `seed ${baseSeed}`);
      long.forEach((row, index) => {
        const [source, column] = [index % Math.max(body.length, 1), idCount + Math.floor(index / Math.max(body.length, 1))];
        assert.deepEqual(row, [...(body[source] ?? []).slice(0, idCount), header[column], body[source]?.[column]], `seed ${baseSeed}`);
      });
    });
  });
});
