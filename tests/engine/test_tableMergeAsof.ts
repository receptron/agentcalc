// MERGEASOF's rules on small tables, as pandas 3.0.5 answers them:
//   python3 -c "import pandas as pd;
//     L=pd.DataFrame({'t':[1,5,10],'g':['a','b','a'],'x':[1,2,3]}); R=pd.DataFrame({'t':[2,3,7,10],'g':['a','b','a','a'],'y':[10,20,30,40]});
//     [print(d, pd.merge_asof(L,R,on='t',direction=d).values.tolist(), pd.merge_asof(L,R,on='t',by='g',direction=d).values.tolist())
//      for d in ['backward','forward','nearest']];
//     one=lambda d, t: pd.merge_asof(pd.DataFrame({'t':[5]}), pd.DataFrame({'t':t,'y':range(len(t))}), on='t', direction=d).values.tolist();
//     print(one('nearest',[4,6]), one('backward',[4,4,6,6]), one('forward',[4,4,6,6]))"
// and pandas refuses an on column out of order, with a blank (NaN) or with text.
// Rerun a generated case with TABLE_MERGE_ASOF_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ASOF_DIRECTIONS, isAsofDirection, mergedAsof } from "../../src/engine/functions/table-merge-asof-math.ts";
import type { MergeSide } from "../../src/engine/functions/table-merge-math.ts";
import { VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { seededRandom } from "./seededRandom.ts";

const LEFT: MergeSide = {
  header: ["t", "g", "x"],
  body: [
    [1, "a", 1],
    [5, "b", 2],
    [10, "a", 3],
  ],
  keys: [0],
};
const RIGHT: MergeSide = {
  header: ["t", "g", "y"],
  body: [
    [2, "a", 10],
    [3, "b", 20],
    [7, "a", 30],
    [10, "a", 40],
  ],
  keys: [0],
};
const byGroup = (side: MergeSide): MergeSide => ({ ...side, keys: [0, 1] });
const onlyTimes = (times: number[]): MergeSide => ({ header: ["t", "y"], body: times.map((time, row) => [time, row]), keys: [0] });
const AT_FIVE: MergeSide = { header: ["t"], body: [[5]], keys: [0] };

describe("MERGEASOF", () => {
  it("takes the last right row at or before, the first at or after, or the nearer, as pandas", () => {
    const header = ["t", "g_x", "x", "g_y", "y"];
    assert.deepEqual(mergedAsof(LEFT, RIGHT, "backward"), [header, [1, "a", 1, "", ""], [5, "b", 2, "b", 20], [10, "a", 3, "a", 40]]);
    assert.deepEqual(mergedAsof(LEFT, RIGHT, "forward"), [header, [1, "a", 1, "a", 10], [5, "b", 2, "a", 30], [10, "a", 3, "a", 40]]);
    assert.deepEqual(mergedAsof(LEFT, RIGHT, "nearest"), [header, [1, "a", 1, "a", 10], [5, "b", 2, "b", 20], [10, "a", 3, "a", 40]]);
  });

  it("looks only within rows of equal by keys, which share one column", () => {
    const header = ["t", "g", "x", "y"];
    assert.deepEqual(mergedAsof(byGroup(LEFT), byGroup(RIGHT), "backward"), [header, [1, "a", 1, ""], [5, "b", 2, 20], [10, "a", 3, 40]]);
    assert.deepEqual(mergedAsof(byGroup(LEFT), byGroup(RIGHT), "forward"), [header, [1, "a", 1, 10], [5, "b", 2, ""], [10, "a", 3, 40]]);
    assert.deepEqual(mergedAsof(byGroup(LEFT), byGroup(RIGHT), "nearest"), [header, [1, "a", 1, 10], [5, "b", 2, 20], [10, "a", 3, 40]]);
  });

  it("takes the row before on a tie for nearest, and the last or first of repeated right values", () => {
    assert.deepEqual(mergedAsof(AT_FIVE, onlyTimes([4, 6]), "nearest"), [
      ["t", "y"],
      [5, 0],
    ]);
    assert.deepEqual(mergedAsof(AT_FIVE, onlyTimes([4, 4, 6, 6]), "backward"), [
      ["t", "y"],
      [5, 1],
    ]);
    assert.deepEqual(mergedAsof(AT_FIVE, onlyTimes([4, 4, 6, 6]), "forward"), [
      ["t", "y"],
      [5, 2],
    ]);
  });

  it("is #VALUE! for an on column out of order, with a blank or with text, on either side", () => {
    [[[2], [1]], [[1], [""]], [["a"]], [[true]]].forEach((times) => {
      const side: MergeSide = { header: ["t"], body: times, keys: [0] };
      assert.deepEqual(mergedAsof(side, RIGHT, "backward"), VALUE_ERROR, JSON.stringify(times));
      assert.deepEqual(mergedAsof(LEFT, { ...side, header: ["t"] }, "backward"), VALUE_ERROR, JSON.stringify(times));
    });
  });

  it("knows its directions and no others", () => {
    assert.ok(ASOF_DIRECTIONS.every(isAsofDirection));
    ["", "Backward", "near", "both"].forEach((name) => assert.equal(isAsofDirection(name), false, name));
  });

  it("reads on and by as headers or numbers, direction in any case, and suffixes", () => {
    const sheet: StoredCellValue[][] = [
      ["t", "g", "x", "", "t", "g", "y"],
      [1, "a", 1, "", 2, "a", 10],
      [5, "b", 2, "", 3, "b", 20],
    ];
    assert.deepEqual(spilledBeside('=MERGEASOF(A1:C3,E1:G3,"t","g","NEAREST")', sheet), [
      ["t", "g", "x", "y"],
      [1, "a", 1, 10],
      [5, "b", 2, 20],
    ]);
    assert.deepEqual(spilledBeside('=MERGEASOF(A1:C3,E1:G3,1,,,{"_l","_r"})', sheet), [
      ["t", "g_l", "x", "g_r", "y"],
      [1, "a", 1, "", ""],
      [5, "b", 2, "b", 20],
    ]);
    ['"nope"', '{"t","g"}', '"t","g","sideways"', '"t",,,{"_l"}', '"t","nope"'].forEach((rest) =>
      assert.deepEqual(spilledBeside(`=MERGEASOF(A1:C3,E1:G3,${rest})`, sheet), [["#VALUE!"]], rest),
    );
  });
});

const baseSeed = Number(process.env["TABLE_MERGE_ASOF_SEED"] ?? Date.now() % 1_000_000);
const CASES = 200;
const TALLEST = 8;
const SPREAD = 20;
const GROUPS = ["a", "b", 1];

function generatedSide(random: () => number, valueName: string): MergeSide {
  const height = Math.floor(random() * TALLEST);
  const times = Array.from({ length: height }, () => Math.floor(random() * SPREAD)).toSorted((a, b) => a - b);
  const body = times.map((time, row) => [time, GROUPS[Math.floor(random() * GROUPS.length)] ?? "a", row]);
  return { header: ["t", "g", valueName], body, keys: [0, 1] };
}

/** Whether the right row `y` is the one `direction` asks of the left row, by brute force over the right rows. */
function isTheRow(right: MergeSide, row: CellValue[], direction: string): boolean {
  const [time, group, , y] = row;
  const candidates = right.body.filter((other) => other[1] === group);
  const distance = (other: CellValue[]): number => Math.abs(Number(other[0]) - Number(time));
  const allowed = candidates.filter((other) =>
    direction === "backward" ? Number(other[0]) <= Number(time) : direction === "forward" ? Number(other[0]) >= Number(time) : true,
  );
  if (y === "") return allowed.length === 0;
  const chosen = right.body[Number(y)] ?? [];
  return allowed.includes(chosen) && allowed.every((other) => distance(chosen) <= distance(other));
}

describe(`MERGEASOF for generated tables (seed ${baseSeed})`, () => {
  it("answers one row per left row, beside a right row of its group no farther than any other allowed", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: CASES }).forEach(() => {
      const [left, right] = [generatedSide(random, "x"), generatedSide(random, "y")];
      ASOF_DIRECTIONS.forEach((direction) => {
        const answer = mergedAsof(left, right, direction);
        assert.ok(Array.isArray(answer), `seed ${baseSeed}: ${direction}`);
        const [, ...rows] = answer;
        assert.equal(rows.length, left.body.length, `seed ${baseSeed}: ${direction}`);
        rows.forEach((row) => assert.ok(isTheRow(right, row, direction), `seed ${baseSeed}: ${direction} ${JSON.stringify(row)}`));
      });
    });
  });
});
