// The series functions' by argument and CUMCOUNT: pandas' groupby(keys, dropna=False, sort=False) with
// cumsum, diff, pct_change, shift, rank and cumcount. The generated checks hold for any series; rerun
// with SERIES_GROUPS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bySeriesGroups, cumulativeCount, groupedPoints, keysPerPoint, withinGroups } from "../../src/engine/functions/series-groups-math.ts";
import { NA_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { pick, seededRandom } from "./seededRandom.ts";

const SALES: StoredCellValue[][] = [
  ["north", 10],
  ["south", 4],
  ["North", 5],
  ["", 7],
  ["south", 6],
  ["north", 1],
  ["", 2],
];
const column = (values: StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);

describe("keysPerPoint", () => {
  it("reads a column's keys from the rows, several columns making one key, and a row's from the columns", () => {
    assert.deepEqual(keysPerPoint([["a"], ["b"]], 2, false), [["a"], ["b"]]);
    assert.deepEqual(
      keysPerPoint(
        [
          ["a", 1],
          ["b", 2],
        ],
        2,
        false,
      ),
      [
        ["a", 1],
        ["b", 2],
      ],
    );
    assert.deepEqual(keysPerPoint([["a", "b", "a"]], 3, true), [["a"], ["b"], ["a"]]);
    assert.deepEqual(
      keysPerPoint(
        [
          ["a", "b"],
          [1, 2],
        ],
        2,
        true,
      ),
      [
        ["a", 1],
        ["b", 2],
      ],
    );
    assert.deepEqual(keysPerPoint([["a", 1]], 1, true), [["a", 1]]);
  });

  it("refuses keys of another size than the series", () => {
    assert.equal(keysPerPoint([["a"], ["b"]], 3, false), VALUE_ERROR);
    assert.equal(keysPerPoint([["a", "b"]], 3, true), VALUE_ERROR);
    assert.equal(keysPerPoint([["a", "b", "c"]], 3, false), VALUE_ERROR);
    assert.equal(keysPerPoint([], 0, false), VALUE_ERROR);
  });
});

describe("groupedPoints", () => {
  it("gathers the points of each key in the order keys first appear, text without regard to case", () => {
    assert.deepEqual(groupedPoints([["a"], ["B"], ["A"], [""], ["b"], [""]]), [
      [0, 2],
      [1, 4],
      [3, 5],
    ]);
    assert.deepEqual(
      groupedPoints([
        ["a", 1],
        ["a", 2],
        ["a", 1],
      ]),
      [[0, 2], [1]],
    );
    assert.deepEqual(groupedPoints([[1], ["1"], [true], ["TRUE"]]), [[0], [1], [2], [3]]);
    assert.deepEqual(groupedPoints([]), []);
  });

  it("answers the first error among the keys", () => {
    assert.equal(groupedPoints([["a"], [NA_ERROR], [VALUE_ERROR]]), NA_ERROR);
  });
});

const firstOfGroup = (points: number[]): CellValue[] => points.map(() => points[0] ?? "");
const refusesOdd = (points: number[]): CellValue[] | typeof VALUE_ERROR => (points.length % 2 === 1 ? VALUE_ERROR : points);

describe("withinGroups and bySeriesGroups", () => {
  it("runs the rule over each group and puts each answer back at its point", () => {
    assert.deepEqual(
      withinGroups(
        [1, 2, 3, 4],
        [
          [0, 2],
          [1, 3],
        ],
        firstOfGroup,
      ),
      [1, 2, 1, 2],
    );
    assert.deepEqual(bySeriesGroups([1, 2, 3], null, firstOfGroup), [1, 1, 1]);
  });

  it("answers the whole series' error first, then a group's", () => {
    assert.equal(bySeriesGroups([1, 2, 3], [[0, 1], [2]], refusesOdd), VALUE_ERROR);
    assert.equal(withinGroups([1, 2, 3, 4], [[0, 1, 2], [3]], refusesOdd), VALUE_ERROR);
    assert.deepEqual(
      bySeriesGroups(
        [1, 2, 3, 4],
        [
          [0, 1],
          [2, 3],
        ],
        refusesOdd,
      ),
      [1, 2, 3, 4],
    );
  });
});

describe("cumulativeCount", () => {
  it("counts each point's place in its group from 0, from the group's end when not ascending", () => {
    assert.deepEqual(
      cumulativeCount(
        5,
        [
          [0, 2, 3],
          [1, 4],
        ],
        true,
      ),
      [0, 0, 1, 2, 1],
    );
    assert.deepEqual(
      cumulativeCount(
        5,
        [
          [0, 2, 3],
          [1, 4],
        ],
        false,
      ),
      [2, 1, 1, 0, 0],
    );
    assert.deepEqual(cumulativeCount(0, [], true), []);
  });
});

describe("the series functions with by", () => {
  it("run within each group: case-blind text keys, and blank keys a group of their own", () => {
    assert.deepEqual(spilledBeside("=CUMSUM(B1:B7,A1:A7)", SALES), column([10, 4, 15, 7, 10, 16, 9]));
    assert.deepEqual(spilledBeside("=DIFF(B1:B7,,A1:A7)", SALES), column(["#N/A", "#N/A", -5, "#N/A", 2, -4, -5]));
    assert.deepEqual(spilledBeside("=PCTCHANGE(B1:B7,1,A1:A7)", SALES), column(["#N/A", "#N/A", -0.5, "#N/A", 0.5, -0.8, 2 / 7 - 1]));
    assert.deepEqual(spilledBeside("=SHIFT(B1:B7,1,0,A1:A7)", SALES), column([0, 0, 10, 0, 4, 5, 7]));
    assert.deepEqual(spilledBeside("=SHIFT(B1:B7,-1,,A1:A7)", SALES), column([5, 6, 1, 2, "#N/A", "#N/A", "#N/A"]));
    assert.deepEqual(spilledBeside('=RANKS(B1:B7,"min",FALSE,A1:A7)', SALES), column([1, 2, 2, 1, 1, 3, 2]));
    assert.deepEqual(spilledBeside("=CUMCOUNT(A1:A7)", SALES), column([0, 0, 1, 0, 1, 2, 1]));
    assert.deepEqual(spilledBeside("=CUMCOUNT(A1:A7,FALSE)", SALES), column([2, 1, 1, 1, 0, 0, 0]));
  });

  it("take several key columns as one key, and lay a row's answers along the row", () => {
    const rows = [
      ["a", 1, 5],
      ["a", 2, 6],
      ["a", 1, 7],
    ];
    assert.deepEqual(spilledBeside("=CUMSUM(C1:C3,A1:B3)", rows), column([5, 6, 12]));
    assert.deepEqual(spilledBeside("=CUMCOUNT(A1:B3)", rows), column([0, 0, 1]));
    assert.deepEqual(spilledBeside('=CUMSUM({1,2,3},{"x","y","x"})', [[""]]), [[1, 2, 4]]);
    assert.deepEqual(spilledBeside('=CUMCOUNT({"x","y","x"})', [[""]]), [[0, 0, 1]]);
  });

  it("refuse keys of another size, answer an error among the keys, and keep the series' own errors", () => {
    assert.equal(formulaValue('=CUMSUM({1,2,3},{"x","y"})'), "#VALUE!");
    assert.equal(spilledBeside("=CUMSUM(B1:B7,A1:A6)", SALES)[0]?.[0], "#VALUE!");
    assert.equal(
      spilledBeside("=CUMSUM(B1:B2,A1:A2)", [
        ["=NA()", 1],
        ["a", 2],
      ])[0]?.[0],
      "#N/A",
    );
    assert.equal(spilledBeside("=CUMCOUNT(A1:A2)", [["=1/0"], ["a"]])[0]?.[0], "#DIV/0!");
    assert.equal(
      spilledBeside("=DIFF(B1:B2,0.5,A1:A2)", [
        ["a", 1],
        ["a", 2],
      ])[0]?.[0],
      "#NUM!",
    );
    assert.equal(
      spilledBeside("=CUMSUM(B1:B2,A1:A2)", [
        ["a", 1],
        ["b", "x"],
      ])[0]?.[0],
      "#VALUE!",
    );
    assert.equal(
      spilledBeside('=RANKS(B1:B2,"bad",,A1:A2)', [
        ["a", 1],
        ["b", 2],
      ])[0]?.[0],
      "#VALUE!",
    );
    assert.equal(formulaValue('=CUMCOUNT({1,2},"x")'), "#VALUE!");
  });
});

const baseSeed = Number(process.env["SERIES_GROUPS_SEED"] ?? Date.now() % 1_000_000);
const CASES = 120;
const MAX_LENGTH = 10;
const KEYS = ["a", "b", "c", ""];
const CALLS = ["CUMSUM(B1:Bn{by})", "DIFF(B1:Bn,1{by})", "PCTCHANGE(B1:Bn,-1{by})", "SHIFT(B1:Bn,1,0{by})", 'RANKS(B1:Bn,"first",FALSE{by})'];
const CELLS: (() => StoredCellValue)[] = [() => 3, () => -2, () => 0, () => 1.5, () => "", () => "x", () => "=NA()"];

const callOf = (template: string, length: number, by: string): string => `=${template.replaceAll("Bn", `B${length}`).replace("{by}", by)}`;
const keyedRows = (keys: StoredCellValue[], values: StoredCellValue[]): StoredCellValue[][] => keys.map((key, row) => [key, values[row] ?? ""]);

describe(`for any grouped series (seed ${baseSeed})`, () => {
  it("one key for every point answers as no by at all, errors included", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const length = 1 + Math.floor(random() * MAX_LENGTH);
      const values = Array.from({ length }, () => (random() < 0.8 ? Math.round(random() * 20) - 5 : pick(random, CELLS)()));
      const rows = keyedRows(
        Array.from({ length }, () => "k"),
        values,
      );
      const template = pick(random, CALLS);
      const plain = spilledBeside(callOf(template, length, ""), rows);
      assert.deepEqual(spilledBeside(callOf(template, length, `,A1:A${length}`), rows), plain, `seed ${baseSeed}: ${template} ${JSON.stringify(values)}`);
    });
  });

  it("each group answers as its own points would alone", () => {
    const random = seededRandom(baseSeed + 1);
    Array.from({ length: CASES }).forEach(() => {
      const length = 1 + Math.floor(random() * MAX_LENGTH);
      const keys = Array.from({ length }, () => pick(random, KEYS));
      const values = Array.from({ length }, () => Math.round(random() * 20) + 1);
      const template = pick(random, CALLS);
      const grouped = spilledBeside(callOf(template, length, `,A1:A${length}`), keyedRows(keys, values)).flat();
      KEYS.forEach((key) => {
        const members = keys.flatMap((each, index) => (each === key ? [index] : []));
        if (members.length === 0) return;
        const alone = spilledBeside(
          callOf(template, members.length, ""),
          keyedRows(
            members.map(() => key),
            members.map((index) => values[index] ?? 0),
          ),
        ).flat();
        assert.deepEqual(
          members.map((index) => grouped[index]),
          alone,
          `seed ${baseSeed}: ${template} ${JSON.stringify(keyedRows(keys, values))}`,
        );
      });
    });
  });

  it("CUMCOUNT is each point's running count of its key, less one", () => {
    const random = seededRandom(baseSeed + 2);
    Array.from({ length: CASES }).forEach(() => {
      const keys = Array.from({ length: 1 + Math.floor(random() * MAX_LENGTH) }, () => pick(random, KEYS));
      const expected = keys.map((key, index) => keys.slice(0, index).filter((each) => each === key).length);
      assert.deepEqual(spilledBeside(`=CUMCOUNT(A1:A${keys.length})`, column(keys)).flat(), expected, `seed ${baseSeed}: ${JSON.stringify(keys)}`);
    });
  });
});
