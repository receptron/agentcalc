// The by argument of ROLLING, EXPANDING, EWM, FILLNA, INTERPOLATE, ZSCORE and RESAMPLE, in both directions:
// windows and fills kept within a group, a blank key a group of its own, a row of points, RESAMPLE's key
// columns, and the refusals (a by of another size, an error among the keys, a count window given dates).
// pandas' answers are in test_seriesByGroupsReference.ts. The generated property checks that each group
// answers as the same call without by over that group's points alone; rerun one with SERIES_BY_GROUPS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const STORES: StoredCellValue[][] = [
  ["a", 1, 45000],
  ["b", 10, 45000],
  ["a", 2, 45001],
  ["b", 20, 45003],
  ["a", 3, 45009],
  ["", 7, 45010],
];
const column = (cells: readonly CellValue[]): CellValue[][] => cells.map((cell) => [cell]);

describe("by on the window, fill and z-score functions", () => {
  it("keeps each window within its group, min_periods counted in it", () => {
    assert.deepEqual(spilledBeside("=ROLLING(B1:B6,2,SUM,,,,A1:A6)", STORES), column(["#N/A", "#N/A", 3, 30, 5, "#N/A"]));
    assert.deepEqual(spilledBeside("=ROLLING(B1:B6,2,SUM,1,,,A1:A6)", STORES), column([1, 10, 3, 30, 5, 7]));
    assert.deepEqual(spilledBeside("=EXPANDING(B1:B6,MAX,,A1:A6)", STORES), column([1, 10, 2, 20, 3, 7]));
    assert.deepEqual(spilledBeside('=ROLLING(B1:B6,"2D",SUM,,C1:C6,,A1:A6)', STORES), column([1, 10, 3, 20, 3, 7]));
  });
  it("fills, interpolates, weighs and scores within each group, a blank key its own group", () => {
    const gaps: StoredCellValue[][] = [
      ["a", 1],
      ["b", ""],
      ["a", ""],
      ["b", 4],
      ["a", 5],
      ["", ""],
    ];
    assert.deepEqual(spilledBeside('=FILLNA(B1:B6,"ffill",A1:A6)', gaps), column([1, "#N/A", 1, 4, 5, "#N/A"]));
    assert.deepEqual(spilledBeside('=FILLNA(B1:B6,"bfill",A1:A6)', gaps), column([1, 4, 5, 4, 5, "#N/A"]));
    assert.deepEqual(spilledBeside("=INTERPOLATE(B1:B6,A1:A6)", gaps), column([1, "#N/A", 3, 4, 5, "#N/A"]));
    assert.deepEqual(spilledBeside("=EWM(B1:B6,1,,,,,A1:A6)", gaps), column([1, "#N/A", 1, 4, 5, "#N/A"]));
    assert.deepEqual(spilledBeside("=ZSCORE(B1:B6,A1:A6)", STORES), column([-1, -0.7071067811865475, 0, 0.7071067811865475, 1, "#DIV/0!"]));
  });
  it("reads a row of points with a row of keys, and compound keys from several columns", () => {
    const row: StoredCellValue[][] = [
      ["a", "b", "a", "b"],
      [1, 2, 3, 4],
    ];
    assert.deepEqual(spilledBeside("=EXPANDING(A2:D2,SUM,,A1:D1)", row), [[1, 2, 4, 6]]);
    const compound: StoredCellValue[][] = [
      ["a", "x", 1],
      ["a", "y", 2],
      ["a", "x", 3],
    ];
    assert.deepEqual(spilledBeside("=EXPANDING(C1:C3,SUM,,A1:B3)", compound), column([1, 2, 4]));
  });
  it("is #VALUE! for a by of another size, the keys' error for an error among them, and a count window still refuses dates", () => {
    [
      "=ROLLING(B1:B6,2,SUM,,,,A1:A5)",
      "=EXPANDING(B1:B6,SUM,,A1:A5)",
      "=EWM(B1:B6,0.5,,,,,A1:A5)",
      '=FILLNA(B1:B6,"ffill",A1:A5)',
      "=INTERPOLATE(B1:B6,A1:A5)",
      "=ZSCORE(B1:B6,A1:A5)",
    ].forEach((formula) => assert.deepEqual(spilledBeside(formula, STORES), [["#VALUE!"]], formula));
    const failing: StoredCellValue[][] = [
      ["a", 1],
      ["=1/0", 2],
    ];
    assert.deepEqual(spilledBeside("=ZSCORE(B1:B2,A1:A2)", failing), [["#DIV/0!"]]);
    ["=ROLLING(B1:B6,2,SUM,,C1:C6,,A1:A6)", '=ROLLING(B1:B6,2,SUM,,,"both",A1:A6)'].forEach((formula) =>
      assert.deepEqual(spilledBeside(formula, STORES), [["#ERROR!"]], formula),
    );
  });
});

describe("by on RESAMPLE", () => {
  it("spills each group's periods from its own first date to its last, its keys before the label", () => {
    assert.deepEqual(spilledBeside('=RESAMPLE(C1:C6,B1:B6,"2D",SUM,A1:A6)', STORES), [
      ["a", 45000, 3],
      ["a", 45002, 0],
      ["a", 45004, 0],
      ["a", 45006, 0],
      ["a", 45008, 3],
      ["b", 45000, 10],
      ["b", 45002, 20],
      ["", 45010, 7],
    ]);
  });
  it("bins each group alone, so groups far apart in time are not one span too long", () => {
    const apart: StoredCellValue[][] = [
      ["a", 0, 1],
      ["b", 1048576, 2],
    ];
    assert.deepEqual(spilledBeside('=RESAMPLE(B1:B2,C1:C2,"D",SUM,A1:A2)', apart), [
      ["a", 0, 1],
      ["b", 1048576, 2],
    ]);
    assert.deepEqual(spilledBeside('=RESAMPLE(B1:B2,C1:C2,"D",SUM)', apart), [["#NUM!"]]);
  });
  it("is #VALUE! for a by of another size", () => {
    assert.deepEqual(spilledBeside('=RESAMPLE(C1:C6,B1:B6,"D",SUM,A1:A4)', STORES), [["#VALUE!"]]);
  });
});

const baseSeed = Number(process.env["SERIES_BY_GROUPS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const TALLEST = 9;
const KEYS = ["a", "b", "c", ""];
const AGGREGATES = ["SUM", "AVERAGE", "MAX", "COUNT"];

interface Drawn {
  keys: string[];
  values: StoredCellValue[];
  gaps: StoredCellValue[];
  dates: number[];
}

function drawn(random: Random): Drawn {
  const length = 1 + Math.floor(random() * TALLEST);
  const keys = Array.from({ length }, () => pick(random, KEYS));
  const values = Array.from({ length }, () => Math.round((random() - 0.5) * 100) / 4);
  const gaps = values.map((value) => (random() < 0.3 ? "" : value));
  const dates = values.map((_value, at) => 45000 + at + (random() < 0.4 ? 1 : 0) * at);
  return { keys, values, gaps, dates };
}

/** The calls of a drawn series, each as its formula with by (over A:keys B:values C:gaps D:dates) and without. */
function calls(random: Random): ((rows: string, by: string) => string)[] {
  const [window, aggregate] = [1 + Math.floor(random() * 3), pick(random, AGGREGATES)];
  return [
    (r, by) => `=ROLLING(B1:B${r},${window},${aggregate},1,,,${by})`,
    (r, by) => `=ROLLING(B1:B${r},"2D",${aggregate},,D1:D${r},"both",${by})`,
    (r, by) => `=EXPANDING(B1:B${r},${aggregate},,${by})`,
    (r, by) => `=EWM(C1:C${r},2,"span",,,,${by})`,
    (r, by) => `=FILLNA(C1:C${r},"ffill",${by})`,
    (r, by) => `=INTERPOLATE(C1:C${r},${by})`,
    (r, by) => `=ZSCORE(B1:B${r},${by})`,
  ];
}

const tableOf = (draw: Drawn, positions: readonly number[]): StoredCellValue[][] =>
  positions.map((at) => [draw.keys[at] ?? "", draw.values[at] ?? "", draw.gaps[at] ?? "", draw.dates[at] ?? 0]);

/** A call with the blank arguments at its end left out, as one written without by. */
const withoutTrailingBlanks = (formula: string): string => formula.replace(/,+\)$/, ")");

/** The answer at every point, laid in a column; a call without by spills one row per point. */
const answersOf = (formula: string, rows: StoredCellValue[][]): CellValue[] => spilledBeside(formula, rows).map((row) => row[0] ?? "");

describe(`by on generated series (seed ${baseSeed})`, () => {
  it("answers each group as the same call without by over the group's points alone, or the error one of them answers", () => {
    console.log(`SERIES_BY_GROUPS_SEED=${baseSeed}`);
    forTrials(baseSeed, TRIALS, (random) => {
      const draw = drawn(random);
      const everyPoint = draw.keys.map((_key, at) => at);
      const groups = KEYS.map((key) => everyPoint.filter((at) => draw.keys[at] === key)).filter((group) => group.length > 0);
      calls(random).forEach((call) => {
        const grouped = answersOf(call(String(draw.keys.length), `A1:A${draw.keys.length}`), tableOf(draw, everyPoint));
        const alone = groups.map((group) => answersOf(withoutTrailingBlanks(call(String(group.length), "")), tableOf(draw, group)));
        const context = `seed ${baseSeed}: ${call("n", "by")} keys ${JSON.stringify(draw.keys)} dates ${JSON.stringify(draw.dates)}`;
        if (draw.keys.length > 1 && grouped.length === 1)
          assert.ok(
            alone.some((answers) => answers.length === 1 && answers[0] === grouped[0]),
            context,
          );
        else
          groups.forEach((group, at) =>
            assert.deepEqual(
              group.map((point) => grouped[point]),
              alone[at],
              context,
            ),
          );
      });
    });
  });
});
