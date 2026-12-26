// A choice decided by a one-cell slice of an array constant (`TAKE({1;2},1)`) is decided by an array, as `{1}` written in
// its place is, so it is taken element by element over its other arguments under every reader (#688).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import type { CellValue } from "../../src/engine/types.ts";

/** Everything `formula` below A1:A4 holding 1 to 4 spills, row by row. */
function spilledBelow(formula: string): CellValue[][] {
  const data = [[{ v: 1 }], [{ v: 2 }], [{ v: 3 }], [{ v: 4 }], [{ v: formula }]];
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return (sheet?.data.slice(data.length - 1) ?? []).map((row) => row.filter((cell) => cell !== null && cell !== ""));
}

const SLICES: readonly (readonly [string, string])[] = [
  ["TAKE({1;2},1)", "{1}"],
  ["CHOOSEROWS({1;2},1)", "{1}"],
  ["TAKE({1,2},,1)", "{1}"],
  ["DROP({1;2},1)", "{2}"],
  ['CHOOSECOLS({"a",2},2)', "{2}"],
  ['TAKE({1;"}"},1)', "{1}"],
  ["TAKE(({1;2}),1)", "{1}"],
];
const SHAPES = [
  "=SUM(IFNA(_,{1,2}))",
  "=SUM(IFERROR(1/(_<3),{1,2}))",
  "=AGGREGATE(9,4,IFNA(_*1,{1,2}))",
  "=SUM(CHOOSE((_<3)+1,{1,2},A3))",
  "=COUNTA(CHOOSE((_<3)+1,{1,2},A3))",
  "=IFNA(_,{1,2})",
  "=SUM(IFNA(_<3,0))",
];

describe("a choice decided by a one-cell slice of an array constant", () => {
  it("answers as the array constant written in its place", () => {
    SLICES.forEach(([slice, constant]) =>
      SHAPES.forEach((shape) => {
        const [sliced, written] = [shape.replaceAll("_", slice), shape.replaceAll("_", constant)];
        assert.deepEqual(spilledBelow(sliced), spilledBelow(written), sliced);
      }),
    );
  });

  it("lifts over the other arguments under SUM, as the issue's table records", () => {
    assert.deepEqual(spilledBelow("=SUM(IFNA(TAKE({1;2},1),{1,2}))"), [[2]]);
    assert.deepEqual(spilledBelow("=SUM(CHOOSE((TAKE({1;2},1)<2)+1,{1,2},A3))"), [[6]]);
    assert.deepEqual(spilledBelow("=COUNTA(CHOOSE((TAKE({1;2},1)<2)+1,{1,2},A3))"), [[2]]);
  });

  it("lifts where the sliced array is held by a name, and a group's slice is an array to GROUPBY and PIVOTBY", () => {
    assert.deepEqual(spilledBelow("=LET(v,{1;2},SUM(IFNA(TAKE(v,1),{1,2})))"), [[2]]);
    assert.deepEqual(spilledBelow("=LAMBDA(v,SUM(IFNA(TAKE(v,1),{1,2})))({1;2})"), [[2]]);
    assert.deepEqual(spilledBelow('=GROUPBY({"c";"c";"a"},{4;7;7},LAMBDA(v,TAKE(v,1)),,0)'), [
      ["a", "#VALUE!"],
      ["c", "#VALUE!"],
    ]);
    const pivot = spilledBelow('=PIVOTBY({"c";"c";"a"},{"x";"x";"x"},{4;7;7},LAMBDA(v,TAKE(v,1)),0,0)');
    assert.deepEqual(
      pivot.slice(1).map((row) => row.slice(1)),
      [
        ["#VALUE!", "#VALUE!"],
        ["#VALUE!", "#VALUE!"],
      ],
    );
  });

  it("a slice of a reference, or of a calculation over constants, is read as before", () => {
    assert.deepEqual(spilledBelow("=SUM(IFNA(TAKE(A1:A2,1),{1,2}))"), [[1]]);
    assert.deepEqual(spilledBelow("=SUM(IFNA(TAKE({1,2;3,4}+{5,6;7,8},1,1),{1,2}))"), [[6]]);
  });
});
