// MERGE against pandas, each join both ways, and properties that hold for any two tables.
// Rerun a generated case with TABLE_MERGE_SEED=<seed>.
//
// The expected values come from pandas 3.0.5:
//   python3 -c "import pandas as pd, numpy as np;
//     L=pd.DataFrame({'id':['b','a','c','a'],'x':[1,2,3,4]}); R=pd.DataFrame({'id':['a','d','b','a'],'y':[10,20,30,40]});
//     [print(h, pd.merge(L,R,on='id',how=h).astype(object).where(lambda m: m.notna(), None).values.tolist())
//      for h in ['inner','left','right','outer']];
//     L2=pd.DataFrame({'k':[1,2],'v':['p','q']}); R2=pd.DataFrame({'key':[2,3],'v':['r','s']});
//     m=pd.merge(L2,R2,left_on='k',right_on='key',how='outer'); print(list(m.columns), m.values.tolist());
//     m=pd.merge(L2.rename(columns={'k':'key'}),R2,on='key'); print(list(m.columns), m.values.tolist());
//     print(pd.merge(pd.DataFrame({'id':['A','a',1]}), pd.DataFrame({'id':['a','1',1],'z':[1,2,3]}), on='id').values.tolist());
//     L3=pd.DataFrame({'id':['b',np.nan,'a'],'x':[1,2,3]}); R3=pd.DataFrame({'id':[np.nan,'a','c'],'y':[10,20,30]});
//     print(pd.merge(L3,R3,on='id').values.tolist(), pd.merge(L3,R3,on='id',how='outer').values.tolist());
//     print(pd.merge(pd.DataFrame({'id':[3,np.nan,1],'x':[1,2,3]}), pd.DataFrame({'id':[2.0,1.0],'y':[5,6]}), on='id', how='outer').values.tolist())"
// Mixed keys in an outer join, x and y each side's row number:
//   python3 -c "import pandas as pd, numpy as np;
//     side=lambda keys, name: pd.DataFrame({'id': keys, name: range(len(keys))});
//     [print(pd.merge(side(l,'x'), side(r,'y'), on='id', how='outer').values.tolist())
//      for l, r in [(['b',2],[1]), ([3,'a',1],['b',2]), (['b',2,np.nan],[1]), ([True,2],['a']), (['\ue000','\U0001d11e','ab'],['none','a'])]]"
// Repeated headers: pandas raises MergeError for each "refused" pair in the test below, and keeps the rest:
//   python3 -c "import pandas as pd;
//     m=lambda lc, rc: pd.merge(pd.DataFrame([['a',*range(1,len(lc))]],columns=lc), pd.DataFrame([['a',*range(1,len(rc))]],columns=rc), on='id');
//     r=m(['id','v','v'],['id','v']); print(list(r.columns), r.values.tolist()); m(['id','v_x','v'],['id','v'])"
// pandas raises for a key label two columns have too.
// NaN (None above) is a blank cell here.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { JOIN_HOWS, isJoinHow, merged, type JoinHow, type MergeSide } from "../../src/engine/functions/table-merge-math.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellArray, CellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const LEFT: MergeSide = {
  header: ["id", "x"],
  body: [
    ["b", 1],
    ["a", 2],
    ["c", 3],
    ["a", 4],
  ],
  key: 0,
};
const RIGHT: MergeSide = {
  header: ["id", "y"],
  body: [
    ["a", 10],
    ["d", 20],
    ["b", 30],
    ["a", 40],
  ],
  key: 0,
};
const HEADER = ["id", "x", "y"];

const keyedSide = (keys: CellValue[], name: string): MergeSide => ({ header: ["id", name], body: keys.map((key, row) => [key, row]), key: 0 });
const headerSide = (header: CellValue[]): MergeSide => ({ header, body: [header.map((_name, column) => (column === 0 ? "a" : column))], key: 0 });

describe("MERGE", () => {
  it("answers pandas' merge for every join, in pandas' row order", () => {
    const expected: Record<JoinHow, CellArray> = {
      inner: [
        ["b", 1, 30],
        ["a", 2, 10],
        ["a", 2, 40],
        ["a", 4, 10],
        ["a", 4, 40],
      ],
      left: [
        ["b", 1, 30],
        ["a", 2, 10],
        ["a", 2, 40],
        ["c", 3, ""],
        ["a", 4, 10],
        ["a", 4, 40],
      ],
      right: [
        ["a", 2, 10],
        ["a", 4, 10],
        ["d", "", 20],
        ["b", 1, 30],
        ["a", 2, 40],
        ["a", 4, 40],
      ],
      outer: [
        ["a", 2, 10],
        ["a", 2, 40],
        ["a", 4, 10],
        ["a", 4, 40],
        ["b", 1, 30],
        ["c", 3, ""],
        ["d", "", 20],
      ],
    };
    JOIN_HOWS.forEach((how) => assert.deepEqual(merged(LEFT, RIGHT, how), [HEADER, ...expected[how]], how));
  });

  it("keeps both key columns when their headers differ, and suffixes clashing names _x and _y", () => {
    const left: MergeSide = {
      header: ["k", "v"],
      body: [
        [1, "p"],
        [2, "q"],
      ],
      key: 0,
    };
    const right: MergeSide = {
      header: ["key", "v"],
      body: [
        [2, "r"],
        [3, "s"],
      ],
      key: 0,
    };
    assert.deepEqual(merged(left, right, "outer"), [
      ["k", "v_x", "key", "v_y"],
      [1, "p", "", ""],
      [2, "q", 2, "r"],
      ["", "", 3, "s"],
    ]);
    assert.deepEqual(merged({ ...left, header: ["key", "v"] }, right, "inner"), [
      ["key", "v_x", "v_y"],
      [2, "q", "r"],
    ]);
  });

  it("matches keys exactly, as pandas does: by case, and a number never equals text", () => {
    const left: MergeSide = { header: ["id"], body: [["A"], ["a"], [1]], key: 0 };
    const right: MergeSide = {
      header: ["id", "z"],
      body: [
        ["a", 1],
        ["1", 2],
        [1, 3],
      ],
      key: 0,
    };
    assert.deepEqual(merged(left, right, "inner"), [
      ["id", "z"],
      ["a", 1],
      [1, 3],
    ]);
    const logical = merged(
      { header: ["id"], body: [[true], [1]], key: 0 },
      {
        header: ["id", "z"],
        body: [
          [1, "one"],
          [true, "yes"],
        ],
        key: 0,
      },
      "inner",
    );
    assert.deepEqual(
      logical,
      [
        ["id", "z"],
        [true, "yes"],
        [1, "one"],
      ],
      "TRUE is not 1 on a sheet, as in UNIQUE, where pandas would match them",
    );
  });

  it("answers the header alone when nothing joins, and sorts mixed keys numbers first, then text, then blank, as pandas does", () => {
    assert.deepEqual(merged({ ...LEFT, body: [["z", 1]] }, RIGHT, "inner"), [HEADER]);
    const mixed = merged({ header: ["id"], body: [["b"], [2]], key: 0 }, { header: ["id"], body: [[1]], key: 0 }, "outer");
    assert.deepEqual(mixed, [["id"], [1], [2], ["b"]]);
    assert.deepEqual(merged(keyedSide([3, "a", 1], "x"), keyedSide(["b", 2], "y"), "outer"), [
      HEADER,
      [1, 2, ""],
      [2, "", 1],
      [3, 0, ""],
      ["a", 1, ""],
      ["b", "", 0],
    ]);
    assert.deepEqual(merged(keyedSide(["b", 2, ""], "x"), keyedSide([1], "y"), "outer"), [HEADER, [1, "", 0], [2, 1, ""], ["b", 0, ""], ["", 2, ""]]);
    assert.deepEqual(merged(keyedSide([true, 2], "x"), keyedSide(["a"], "y"), "outer"), [HEADER, [true, 0, ""], [2, 1, ""], ["a", "", 0]]);
    const astral = merged(keyedSide(["\uE000", "\u{1D11E}", "ab"], "x"), keyedSide(["none", "a"], "y"), "outer");
    assert.ok(Array.isArray(astral));
    assert.deepEqual(
      astral.map(([key]) => key),
      ["id", "a", "ab", "none", "\uE000", "\u{1D11E}"],
      "by code point, as Python orders text",
    );
  });

  it("matches blank keys with each other and puts them last in an outer join, as pandas does NaN", () => {
    const left: MergeSide = {
      header: ["id", "x"],
      body: [
        ["b", 1],
        ["", 2],
        ["a", 3],
      ],
      key: 0,
    };
    const right: MergeSide = {
      header: ["id", "y"],
      body: [
        ["", 10],
        ["a", 20],
        ["c", 30],
      ],
      key: 0,
    };
    assert.deepEqual(merged(left, right, "inner"), [HEADER, ["", 2, 10], ["a", 3, 20]]);
    assert.deepEqual(merged(left, right, "outer"), [HEADER, ["a", 3, 20], ["b", 1, ""], ["c", "", 30], ["", 2, 10]]);
    const numbers = merged(
      {
        header: ["id", "x"],
        body: [
          [3, 1],
          ["", 2],
          [1, 3],
        ],
        key: 0,
      },
      {
        header: ["id", "y"],
        body: [
          [2, 5],
          [1, 6],
        ],
        key: 0,
      },
      "outer",
    );
    assert.deepEqual(numbers, [HEADER, [1, 3, 6], [2, "", 5], [3, 1, ""], ["", 2, ""]]);
  });

  it("is #VALUE! where a suffix makes a name pandas refuses, and keeps names a side already repeats", () => {
    const refused = [
      [
        ["id", "v_x", "v"],
        ["id", "v"],
      ],
      [
        ["id", "v"],
        ["id", "v", "v_y"],
      ],
      [
        ["id", "v", "v_x"],
        ["id", "v", "v"],
      ],
      [
        ["id", "v_x", "v", "v"],
        ["id", "v"],
      ],
      [
        ["id", "v", "v_y"],
        ["id", "v"],
      ],
      [
        ["id", "v"],
        ["id", "v", "v_x"],
      ],
    ];
    refused.forEach(([left = [], right = []]) =>
      assert.deepEqual(merged(headerSide(left), headerSide(right), "inner"), VALUE_ERROR, JSON.stringify([left, right])),
    );
    assert.deepEqual(merged(headerSide(["id", "v", "v"]), headerSide(["id", "v"]), "inner"), [
      ["id", "v_x", "v_x", "v_y"],
      ["a", 1, 2, 1],
    ]);
    assert.deepEqual(merged(headerSide(["id", "v", "v"]), headerSide(["id", "v", "v"]), "inner"), [
      ["id", "v_x", "v_x", "v_y", "v_y"],
      ["a", 1, 2, 1, 2],
    ]);
    assert.deepEqual(merged(headerSide(["id", "w", "w"]), headerSide(["id", "v"]), "inner"), [
      ["id", "w", "w", "v"],
      ["a", 1, 2, 1],
    ]);
  });

  it("knows its joins and no others", () => {
    assert.ok(JOIN_HOWS.every(isJoinHow));
    ["", "Inner", "full", "cross"].forEach((name) => assert.equal(isJoinHow(name), false, name));
  });

  it("reads its keys as headers or column numbers, right_key defaulting to left_key, and how in any case", () => {
    const sheet: CellValue[][] = [
      ["id", "x", "", "id", "y"],
      ["b", 1, "", "a", 10],
      ["a", 2, "", "b", 30],
    ];
    const inner = [HEADER, ["b", 1, 30], ["a", 2, 10]];
    assert.deepEqual(spilledBeside('=MERGE(A1:B3,D1:E3,"id")', sheet), inner);
    assert.deepEqual(spilledBeside("=MERGE(A1:B3,D1:E3,1,1)", sheet), inner);
    assert.deepEqual(spilledBeside('=MERGE(A1:B3,D1:E3,"id",,"LEFT")', sheet), inner);
  });

  it("is #VALUE! for a key that is not there and for an unknown join", () => {
    const sheet: CellValue[][] = [
      ["id", "x", "", "id", "y"],
      ["a", 1, "", "a", 2],
    ];
    ['=MERGE(A1:B2,D1:E2,"nope")', "=MERGE(A1:B2,D1:E2,3)", "=MERGE(A1:B2,D1:E2,1.5)", '=MERGE(A1:B2,D1:E2,1,1,"cross")'].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, sheet), [["#VALUE!"]], formula),
    );
    const twoIds: CellValue[][] = [
      ["id", "id", "", "id", "y"],
      ["a", 1, "", "a", 2],
    ];
    assert.deepEqual(spilledBeside('=MERGE(A1:B2,D1:E2,"id")', twoIds), [["#VALUE!"]], "a key header two columns have");
    assert.deepEqual(spilledBeside("=MERGE(A1:B2,D1:E2,1)", twoIds)[0], ["id", "id", "y"], "a key column number picks one");
  });
});

const baseSeed = Number(process.env.TABLE_MERGE_SEED ?? Date.now() % 1_000_000);
const CASES = 200;
const TALLEST = 8;
const KEYS = ["a", "b", "c", 1, 2];

function generatedSide(random: () => number, valueName: string): MergeSide {
  const height = Math.floor(random() * TALLEST);
  return { header: ["id", valueName], body: Array.from({ length: height }, (_, row) => [KEYS[Math.floor(random() * KEYS.length)] ?? "a", row]), key: 0 };
}

const keyCount = (side: MergeSide, key: CellValue): number => side.body.filter((row) => row[0] === key).length;

/** How many rows a join must give: each key's left count × right count, plus the lone rows it keeps. */
function expectedCount(left: MergeSide, right: MergeSide, how: JoinHow): number {
  const leftAlone = left.body.filter((row) => keyCount(right, row[0] ?? "") === 0).length;
  const rightAlone = right.body.filter((row) => keyCount(left, row[0] ?? "") === 0).length;
  const pairs = left.body.reduce((total, row) => total + keyCount(right, row[0] ?? ""), 0);
  return pairs + (how === "left" || how === "outer" ? leftAlone : 0) + (how === "right" || how === "outer" ? rightAlone : 0);
}

describe(`for generated tables (seed ${baseSeed})`, () => {
  it("every join gives each key's left × right rows plus the lone rows it keeps, each joined row on one key", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const [left, right] = [generatedSide(random, "x"), generatedSide(random, "y")];
      JOIN_HOWS.forEach((how) => {
        const answer = merged(left, right, how);
        assert.ok(Array.isArray(answer), `seed ${baseSeed}: ${how}`);
        const [, ...rows] = answer;
        assert.equal(rows.length, expectedCount(left, right, how), `seed ${baseSeed}: ${how}`);
        rows.forEach(([key, x, y]) => {
          if (x !== "") assert.equal(left.body[Number(x)]?.[0], key, `seed ${baseSeed}: ${how}`);
          if (y !== "") assert.equal(right.body[Number(y)]?.[0], key, `seed ${baseSeed}: ${how}`);
        });
      });
    });
  });
});
