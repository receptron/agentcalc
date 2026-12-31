import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isInJoined, joinedSpans, runEndIn, wholeRowRuns } from "../../src/engine/rowSpanIndex.ts";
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

describe("wholeRowRuns and runEndIn", () => {
  it("ends a held row's run with the spans holding it, adjoining ones too, and a free row's before the next span", () => {
    const runs = wholeRowRuns([
      { first: 2, last: 3 },
      { first: 4, last: 4 },
      { first: 8, last: 8 },
    ]);
    assert.deepEqual(
      [0, 2, 4, 5, 8, 9].map((row) => runEndIn(runs, row)),
      [1, 4, 4, 7, 8, Infinity],
    );
    assert.equal(runEndIn([], 3), Infinity);
  });

  it("holds the whole rows between a span's bounds, so a fractional bound neither stalls nor shifts a run", () => {
    assert.deepEqual(wholeRowRuns([{ first: 2.5, last: 4 }]), [{ first: 3, last: 4 }]);
    assert.deepEqual(
      [0, 3].map((row) => runEndIn(wholeRowRuns([{ first: 2.5, last: 4 }]), row)),
      [2, 4],
    );
    assert.deepEqual(
      wholeRowRuns([
        { first: 2.2, last: 2.8 },
        { first: Number.NaN, last: 3 },
      ]),
      [],
    );
  });

  it(`ends every whole row's run, at or after the row, as a scan of the spans does (seeds 0–${SEEDS - 1})`, () => {
    Array.from({ length: SEEDS }, (_, seed) => seed).forEach((seed) => {
      const spans = generatedSpans(seededRandom(seed));
      const runs = wholeRowRuns(spans);
      ROWS.filter((row) => row >= 0).forEach((row) => {
        const end = runEndIn(runs, row);
        assert.ok(end >= row, `seed ${seed} row ${row}`);
        assert.equal(end, scannedRunEnd(spans, row), `seed ${seed} row ${row} ${JSON.stringify(spans)}`);
      });
    });
  });
});
