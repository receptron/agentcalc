// The order of GROUPBY's groups under sort_order (groupOrder.ts), and the header row GROUPBY reads
// when field_headers is left out.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupOrder, groupSortPlan, type GroupSortPlan, type OrderedGroup } from "../../src/engine/functions/groupOrder.ts";
import { hasHeaderRow } from "../../src/engine/functions/group-by-math.ts";
import { DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { seededRandom } from "./seededRandom.ts";

const plan = (orders: number[], keyWidth: number, valueWidth: number): GroupSortPlan => {
  const made = groupSortPlan(orders, keyWidth, valueWidth);
  assert.ok(made, `${orders.join(",")} is a plan`);
  return made;
};

const SEED_RANGE = 100000;
const CASES = 200;
const MAX_GROUPS = 8;
const KEY_VALUES = 5;

const keysIn = (groups: OrderedGroup[], order: number[]): CellValue[][] => order.map((index) => groups[index]?.key ?? []);

describe("groupSortPlan", () => {
  it("left out, every key ascending and no value column", () => {
    assert.deepEqual(groupSortPlan([], 2, 1), { keyOrders: [1, 1], valueColumn: null, valueOrder: 1 });
  });

  it("sets each named key's direction, the others staying ascending", () => {
    assert.deepEqual(plan([-2], 2, 1).keyOrders, [1, -1]);
    assert.deepEqual(plan([1, -2], 2, 1).keyOrders, [1, -1]);
    assert.deepEqual(plan([-1, 1], 2, 1).keyOrders, [1, 1], "the last naming of a key wins");
  });

  it("takes a value column alone", () => {
    assert.deepEqual(plan([-3], 2, 1), { keyOrders: [1, 1], valueColumn: 0, valueOrder: -1 });
  });

  it("refuses 0, a column past the answer, and a value column beside another (Excel's groupby_sort_order_vector)", () => {
    assert.equal(groupSortPlan([0], 1, 1), null);
    assert.equal(groupSortPlan([3], 1, 1), null);
    assert.equal(groupSortPlan([-4], 2, 1), null);
    assert.equal(groupSortPlan([1, -3], 2, 1), null);
    assert.equal(groupSortPlan([3, 3], 2, 1), null);
  });
});

describe("groupOrder", () => {
  const twoKeys: OrderedGroup[] = [{ key: ["x", "b"] }, { key: ["y", "a"] }, { key: ["x", "a"] }, { key: ["y", "b"] }];

  it("keeps the keys a hierarchy: a descending second key sorts within an ascending first (groupby_sort_order_vector_second_key_desc)", () => {
    assert.deepEqual(keysIn(twoKeys, groupOrder(twoKeys, plan([-2], 2, 1))), [
      ["x", "b"],
      ["x", "a"],
      ["y", "b"],
      ["y", "a"],
    ]);
    assert.deepEqual(keysIn(twoKeys, groupOrder(twoKeys, plan([-1], 2, 1))), [
      ["y", "a"],
      ["y", "b"],
      ["x", "a"],
      ["x", "b"],
    ]);
  });

  it("orders by a value column at each level, outer levels by their prefix's aggregate first", () => {
    const groups: OrderedGroup[] = [
      { key: ["a", "p"], value: 9, prefixValues: [10] },
      { key: ["a", "q"], value: 1, prefixValues: [10] },
      { key: ["b", "p"], value: 5, prefixValues: [5] },
    ];
    assert.deepEqual(keysIn(groups, groupOrder(groups, plan([3], 2, 1))), [
      ["b", "p"],
      ["a", "q"],
      ["a", "p"],
    ]);
    assert.deepEqual(keysIn(groups, groupOrder(groups, plan([-3], 2, 1))), [
      ["a", "p"],
      ["a", "q"],
      ["b", "p"],
    ]);
  });

  it("puts error keys last either way, and keeps ties in their order", () => {
    const groups: OrderedGroup[] = [{ key: [DIV_ZERO_ERROR] }, { key: ["b"] }, { key: ["a"] }];
    assert.deepEqual(groupOrder(groups, plan([1], 1, 1)), [2, 1, 0]);
    assert.deepEqual(groupOrder(groups, plan([-1], 1, 1)), [1, 2, 0]);
    assert.deepEqual(groupOrder([{ key: ["a"] }, { key: ["A"] }], plan([1], 1, 1)), [0, 1]);
  });

  it("puts a group with an error anywhere in its key last, under a value sort too", () => {
    const valued: OrderedGroup[] = [
      { key: [DIV_ZERO_ERROR], value: 1 },
      { key: ["b"], value: 100 },
    ];
    assert.deepEqual(groupOrder(valued, plan([2], 1, 1)), [1, 0]);
    assert.deepEqual(groupOrder(valued, plan([-2], 1, 1)), [1, 0]);
    const inner: OrderedGroup[] = [{ key: ["a", DIV_ZERO_ERROR] }, { key: ["b", "x"] }];
    assert.deepEqual(groupOrder(inner, plan([1], 2, 1)), [1, 0]);
  });

  it("orders a single key column the same whatever it is given (generated)", () => {
    const seed = Number(process.env.GROUP_SEED ?? Date.now() % SEED_RANGE);
    console.log(`groupOrder seed ${seed} (rerun with GROUP_SEED=${seed})`);
    const random = seededRandom(seed);
    Array.from({ length: CASES }, () => {
      const groups: OrderedGroup[] = Array.from({ length: 1 + Math.floor(random() * MAX_GROUPS) }, () => ({ key: [Math.floor(random() * KEY_VALUES)] }));
      const order = groupOrder(groups, plan([1], 1, 1)).map((index) => Number(groups[index]?.key[0]));
      assert.deepEqual(
        order,
        order.toSorted((left, right) => left - right),
        `seed ${seed}`,
      );
      assert.deepEqual(
        groupOrder(groups, plan([1], 1, 1)).toSorted(),
        groups.map((_, index) => index),
        `seed ${seed}: a permutation`,
      );
    });
  });
});

describe("hasHeaderRow", () => {
  it("reads one when some value column's first cell is text and its second is not", () => {
    assert.equal(hasHeaderRow([["v"], [1]]), true);
    assert.equal(hasHeaderRow([["v"], [true]]), true);
    assert.equal(hasHeaderRow([["v"], [""]]), true, "a blank second cell is not text");
    assert.equal(
      hasHeaderRow([
        ["v1", 5],
        [1, 10],
      ]),
      true,
      "one column is enough (groupby_auto_2valcols_mixed)",
    );
    assert.equal(
      hasHeaderRow([
        [1, "v"],
        [2, 1],
      ]),
      true,
    );
  });

  it("does not when no column has text over something else, or there is one row", () => {
    assert.equal(hasHeaderRow([["v"], ["w"]]), false);
    assert.equal(hasHeaderRow([[1], [2]]), false);
    assert.equal(hasHeaderRow([[""], [1]]), false, "a blank first cell is not text");
    assert.equal(hasHeaderRow([["v"]]), false);
    assert.equal(hasHeaderRow([]), false);
  });
});
