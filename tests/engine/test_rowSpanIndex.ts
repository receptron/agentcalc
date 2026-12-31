import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isInJoined, joinedSpans, runEndInJoined } from "../../src/engine/rowSpanIndex.ts";
import { isRowHiddenIn } from "../../src/engine/hiddenRows.ts";
import type { RowSpan } from "../../src/engine/types.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const [SPAN_COUNT_REACH, ROW_REACH, REVERSED_ODDS, ODD_VALUE_ODDS] = [12, 40, 0.15, 0.05];
const ODD_VALUES = [Number.NaN, -1, 2.5, Infinity, -Infinity];

function generatedSpans(random: Random): RowSpan[] {
  const int = (high: number): number => Math.floor(random() * (high + 1));
  const bound = (): number => (random() < ODD_VALUE_ODDS ? (ODD_VALUES[int(ODD_VALUES.length - 1)] ?? 0) : int(ROW_REACH));
  return Array.from({ length: int(SPAN_COUNT_REACH) }, () => {
    const [first, last] = [bound(), bound()];
    return random() < REVERSED_ODDS || first <= last ? { first, last } : { first: last, last: first };
  });
}

const SEEDS = 5000;
const ROWS = Array.from({ length: ROW_REACH + 3 }, (_, index) => index - 1);

describe("joinedSpans and isInJoined", () => {
  it("joins overlapping spans in order and drops those that hold no row", () => {
    const spans = [
      { first: 8, last: 9 },
      { first: 5, last: 3 },
      { first: 0, last: 2 },
      { first: 2, last: 4 },
      { first: 6, last: 6 },
    ];
    assert.deepEqual(joinedSpans(spans), [
      { first: 0, last: 4 },
      { first: 6, last: 6 },
      { first: 8, last: 9 },
    ]);
    assert.deepEqual(spans[2], { first: 0, last: 2 });
  });

  it("tells no row in no spans", () => {
    assert.equal(isInJoined([], 0), false);
    assert.equal(isInJoined(joinedSpans([{ first: 3, last: 1 }]), 2), false);
  });

  it(`tells every row as a scan of the spans does (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const spans = generatedSpans(seededRandom(seed));
      const joined = joinedSpans(spans);
      ROWS.forEach((row) => assert.equal(isInJoined(joined, row), isRowHiddenIn(spans, row), `seed ${seed} row ${row} ${JSON.stringify(spans)}`));
    });
  });
});

/** The last row from `row` on that `spans` hold or leave alike, by a scan up to past every span; Infinity past them. */
function scannedRunEnd(spans: RowSpan[], row: number): number {
  const held = isRowHiddenIn(spans, row);
  const differs = Array.from({ length: 2 * ROW_REACH }, (_, index) => row + 1 + index).find((at) => isRowHiddenIn(spans, at) !== held);
  return differs === undefined ? Infinity : differs - 1;
}

describe("runEndInJoined", () => {
  it("ends a held row's run with its span and a free row's before the next span", () => {
    const joined = joinedSpans([
      { first: 2, last: 4 },
      { first: 8, last: 8 },
    ]);
    assert.deepEqual(
      [0, 2, 4, 5, 8, 9].map((row) => runEndInJoined(joined, row)),
      [1, 4, 4, 7, 8, Infinity],
    );
    assert.equal(runEndInJoined([], 3), Infinity);
  });

  it(`ends every row's run as a scan of the spans does (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const spans = generatedSpans(seededRandom(seed)).filter(({ first, last }) => Number.isInteger(first) && Number.isInteger(last));
      const joined = joinedSpans(spans);
      ROWS.filter((row) => row >= 0).forEach((row) =>
        assert.equal(runEndInJoined(joined, row), scannedRunEnd(spans, row), `seed ${seed} row ${row} ${JSON.stringify(spans)}`),
      );
    });
  });
});
