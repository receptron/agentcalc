// Where a reference's rows or columns go when some are inserted or deleted, checked against a model
// that moves every index of the span one by one: the new span is the run of indexes its cells (and,
// for an insert strictly inside it, the inserted ones) land on, cut at the grid's edge; none left is #REF!.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { shiftedSpan, type AxisChange, type IndexSpan } from "../../src/engine/axisShift.ts";

const LAST = 9;

const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, offset) => from + offset);

/** The indexes the span's cells land on, each moved by itself. */
function landedIndexes(low: number, high: number, change: AxisChange): number[] {
  const blockEnd = change.at + change.count - 1;
  if (change.kind === "delete")
    return range(low, high)
      .filter((index) => index < change.at || index > blockEnd)
      .map((index) => (index > blockEnd ? index - change.count : index));
  const moved = range(low, high).map((index) => (index >= change.at ? index + change.count : index));
  const insertedInside = low < change.at && change.at <= high ? range(change.at, blockEnd) : [];
  return [...moved, ...insertedInside].filter((index) => index <= change.last);
}

function modelSpan(span: IndexSpan, change: AxisChange): IndexSpan | null {
  const [low, high] = [Math.min(span.start, span.end), Math.max(span.start, span.end)];
  const landed = landedIndexes(low, high, change);
  if (landed.length === 0) return null;
  const [first, last] = [Math.min(...landed), Math.max(...landed)];
  return span.start <= span.end ? { start: first, end: last } : { start: last, end: first };
}

function everyChange(): AxisChange[] {
  return (["insert", "delete"] as const).flatMap((kind) =>
    range(1, LAST).flatMap((at) => range(1, kind === "delete" ? LAST - at + 1 : LAST).map((count): AxisChange => ({ kind, at, count, last: LAST }))),
  );
}

describe("shiftedSpan", () => {
  it("matches the index-by-index model for every span and change on a small grid, either order", () => {
    const spans = range(1, LAST).flatMap((start) => range(1, LAST).map((end) => ({ start, end })));
    const checked = everyChange().flatMap((change) =>
      spans.map((span) => {
        assert.deepEqual(shiftedSpan(span, change), modelSpan(span, change), JSON.stringify({ span, change }));
        return 1;
      }),
    );
    assert.ok(checked.length > spans.length);
  });

  const insert = (at: number, count: number): AxisChange => ({ kind: "insert", at, count, last: LAST });
  const remove = (at: number, count: number): AxisChange => ({ kind: "delete", at, count, last: LAST });

  it("grows a range when rows are inserted strictly inside it, moves it whole when inserted at its first row", () => {
    assert.deepEqual(shiftedSpan({ start: 2, end: 5 }, insert(3, 1)), { start: 2, end: 6 });
    assert.deepEqual(shiftedSpan({ start: 2, end: 5 }, insert(2, 1)), { start: 3, end: 6 });
    assert.deepEqual(shiftedSpan({ start: 2, end: 5 }, insert(5, 2)), { start: 2, end: 7 });
  });

  it("leaves a range when rows are inserted just past it, or rows deleted after it", () => {
    assert.deepEqual(shiftedSpan({ start: 2, end: 5 }, insert(6, 3)), { start: 2, end: 5 });
    assert.deepEqual(shiftedSpan({ start: 2, end: 5 }, remove(6, 3)), { start: 2, end: 5 });
  });

  it("shrinks a range losing some rows and moves an end inside the block to its edge", () => {
    assert.deepEqual(shiftedSpan({ start: 2, end: 6 }, remove(3, 2)), { start: 2, end: 4 });
    assert.deepEqual(shiftedSpan({ start: 2, end: 6 }, remove(1, 3)), { start: 1, end: 3 });
    assert.deepEqual(shiftedSpan({ start: 2, end: 6 }, remove(5, 3)), { start: 2, end: 4 });
  });

  it("is null for a cell or a range whose rows are all deleted", () => {
    assert.equal(shiftedSpan({ start: 4, end: 4 }, remove(4, 1)), null);
    assert.equal(shiftedSpan({ start: 3, end: 5 }, remove(2, 5)), null);
  });

  it("is null for a cell or a first end pushed past the grid, and holds a last end at its edge", () => {
    assert.equal(shiftedSpan({ start: LAST, end: LAST }, insert(1, 1)), null);
    assert.deepEqual(shiftedSpan({ start: 3, end: LAST }, insert(1, 1)), { start: 4, end: LAST });
  });

  it("keeps a reversed range reversed", () => {
    assert.deepEqual(shiftedSpan({ start: 5, end: 2 }, insert(3, 1)), { start: 6, end: 2 });
    assert.deepEqual(shiftedSpan({ start: 6, end: 2 }, remove(3, 2)), { start: 4, end: 2 });
  });
});
