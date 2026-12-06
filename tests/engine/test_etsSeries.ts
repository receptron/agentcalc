// FORECAST.ETS's series preparation, ported from formulon: the bit-level helpers, calendar arithmetic, the
// ordering sort, step detection, the grid rebuild and reading the cells as pairs.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareBits, divZero, topBitsZero, toUint32 } from "../../src/engine/functions/etsBits.ts";
import { addMonths, calendarPlace, isDateSerial, monthWalk, ymdOf } from "../../src/engine/functions/etsCalendar.ts";
import { sortPairs } from "../../src/engine/functions/etsSort.ts";
import { addStep, detectStep, emptyStepStats, type Timeline } from "../../src/engine/functions/etsStep.ts";
import { AGGREGATION } from "../../src/engine/functions/etsGrid.ts";
import { prepareSeries, readPairs, type PreparedSeries } from "../../src/engine/functions/etsSeries.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const MS_PER_DAY = 86400000;
// Serial 0 is 1899-12-30.
const SERIAL_EPOCH_MS = Date.UTC(1899, 11, 30);

/** A deterministic stream in [0, 1). */
function stream(seed: number): () => number {
  const state = { value: seed };
  return () => {
    state.value = (state.value * 1103515245 + 12345) % 2147483648;
    return state.value / 2147483648;
  };
}

const serialOfUtc = (year: number, month: number, day: number): number => (Date.UTC(year, month - 1, day) - SERIAL_EPOCH_MS) / MS_PER_DAY;

function stepOf(times: number[]): { timeline: Timeline; irregular: boolean } {
  const stats = emptyStepStats();
  times.slice(1).forEach((time, index) => addStep(stats, time - (times[index] ?? 0)));
  const step = detectStep(times, stats);
  assert.ok(!isSpreadsheetErrorValue(step), JSON.stringify(times));
  return step;
}

function series(times: CellValue[], values: CellValue[], completion = 1, aggregation: number = AGGREGATION.average): PreparedSeries {
  const prepared = prepareSeries(values, times, completion, aggregation);
  assert.ok(!isSpreadsheetErrorValue(prepared), JSON.stringify({ times, values }));
  return prepared;
}

describe("the bit-level helpers", () => {
  it("compare as numbers do, with -0 below +0 and a NaN past every number", () => {
    assert.equal(compareBits(1, 2), -1);
    assert.equal(compareBits(-2, -1), -1);
    assert.equal(compareBits(-0, 0), -1);
    assert.equal(compareBits(0, -0), 1);
    assert.equal(compareBits(-0, -1), 1);
    assert.equal(compareBits(3, 3), 0);
    assert.equal(compareBits(Number.NaN, Infinity), 1);
    assert.equal(compareBits(Number.NaN, Number.NaN), 0);
  });

  it("tell a +0 or tiny positive value, and guard quotients and whole parts", () => {
    assert.deepEqual([topBitsZero(0), topBitsZero(-0), topBitsZero(2 ** -1030), topBitsZero(2 ** -1000), topBitsZero(-1)], [true, false, true, false, false]);
    assert.deepEqual([toUint32(-3.7), toUint32(Number.NaN), toUint32(1e20)], [3, 0, 4294967295]);
    assert.deepEqual([divZero(1, 0), divZero(1, 1e-320), divZero(1e300, 1e-300), divZero(6, 3)], [0, 0, 0, 2]);
  });
});

describe("the calendar", () => {
  it("reads a serial as the date the UTC calendar gives it", () => {
    const next = stream(7);
    Array.from({ length: 2000 }, () => Math.floor(next() * 2958465)).forEach((serial) => {
      const date = new Date(SERIAL_EPOCH_MS + serial * MS_PER_DAY);
      assert.deepEqual(ymdOf(serial + 0.75), { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() }, String(serial));
    });
  });

  it("is a date from 0 to 9999-12-31, and not -0, a negative or later serial", () => {
    assert.deepEqual([isDateSerial(0), isDateSerial(2958465.5), isDateSerial(-0), isDateSerial(-1), isDateSerial(2958466)], [true, true, false, false, false]);
  });

  it("steps whole months keeping the day, a day past the month's end rolling over", () => {
    const date = ymdOf(serialOfUtc(2024, 1, 31));
    assert.equal(addMonths(date, 1), serialOfUtc(2024, 3, 2));
    assert.equal(addMonths(date, 1), serialOfUtc(2024, 3, 31));
    assert.equal(addMonths(date, -4), serialOfUtc(2023, 12, 1));
    assert.equal(addMonths(ymdOf(serialOfUtc(2024, 5, 15)), -17), serialOfUtc(2022, 12, 15));
  });

  it("walks to the month-step node nearest a time, counting the steps; #VALUE! for no step", () => {
    const start = serialOfUtc(2023, 1, 15);
    assert.deepEqual(monthWalk(1, start, serialOfUtc(2023, 4, 20)), { node: serialOfUtc(2023, 4, 15), count: 3 });
    assert.deepEqual(monthWalk(3, start, serialOfUtc(2022, 6, 1)), { node: serialOfUtc(2022, 7, 15), count: -2 });
    assert.deepEqual(monthWalk(1, start, start + 3), { node: start, count: 0 });
    assert.equal(monthWalk(0, start, start + 40), VALUE_ERROR);
  });

  it("places a target on a node, between two nodes in proportion, or #NUM! past 2^53 days", () => {
    const last = serialOfUtc(2023, 12, 1);
    assert.deepEqual(calendarPlace(1, last, serialOfUtc(2024, 2, 1)), { position: 2, interpolated: false });
    assert.deepEqual(calendarPlace(1, last, serialOfUtc(2023, 10, 1)), { position: -2, interpolated: false });
    assert.deepEqual(calendarPlace(1, last, serialOfUtc(2024, 1, 16)), { position: 1 + 15 / 31, interpolated: true });
    assert.deepEqual(calendarPlace(12, last, serialOfUtc(2025, 6, 1)), { position: 1 + 182 / 365, interpolated: true });
    assert.equal(calendarPlace(1, last, 2 ** 60), NUM_ERROR);
  });
});

describe("the ordering sort", () => {
  it("sorts keys ascending, carrying each value with its key", () => {
    const next = stream(11);
    Array.from({ length: 300 }, () => 1 + Math.floor(next() * 40)).forEach((length) => {
      const keys = Array.from({ length }, () => Math.floor(next() * 12) - 3);
      const values = keys.map((key, index) => key * 1000 + index);
      const sortedKeys = [...keys];
      const carried = [...values];
      sortPairs(sortedKeys, carried, 0, length - 1);
      assert.deepEqual(
        sortedKeys,
        keys.toSorted((left, right) => left - right),
      );
      assert.deepEqual(
        carried.toSorted((left, right) => left - right),
        values.toSorted((left, right) => left - right),
      );
      carried.forEach((value, index) => assert.equal(Math.floor(value / 1000), sortedKeys[index]));
    });
  });

  it("sorts only the range asked, values or not", () => {
    const keys = [9, 5, 3, 1, 0];
    sortPairs(keys, null, 1, 3);
    assert.deepEqual(keys, [9, 1, 3, 5, 0]);
  });
});

describe("the step", () => {
  it("is the gap of a constant timeline, by months only for a short monthly one", () => {
    assert.deepEqual(stepOf([1, 2, 3, 4]).timeline, { step: 1, isDate: true, months: 0, count: 3, last: 0 });
    assert.equal(stepOf([-3, -1, 1]).timeline.isDate, false);
    assert.deepEqual(stepOf([45000, 45031, 45062]).timeline.months, 1);
    assert.deepEqual(stepOf([45000, 45031, 45062, 45093, 45124]).timeline.months, 0);
  });

  it("is a calendar month or quarter over real months, which differ in length", () => {
    const months = Array.from({ length: 12 }, (_, index) => serialOfUtc(2023, index + 1, 1));
    assert.deepEqual(stepOf(months), { timeline: { step: 31, isDate: true, months: 1, count: 11, last: 0 }, irregular: false });
    const quarters = Array.from({ length: 8 }, (_, index) => serialOfUtc(2023 + Math.floor(index / 4), (index % 4) * 3 + 1, 1));
    assert.equal(stepOf(quarters).timeline.months, 3);
  });

  it("covers most gaps, the timeline irregular when some are off it or repeated", () => {
    assert.deepEqual(stepOf([1, 2, 3, 4, 5.5, 6.5, 7.5, 8.5]).irregular, true);
    assert.deepEqual(stepOf([1, 1, 2, 3, 4]).irregular, true);
  });

  it("is #NUM! when no step covers more than half the gaps, or every gap is zero", () => {
    const stats = emptyStepStats();
    [1, 2, 3, 4].forEach((gap) => addStep(stats, gap));
    assert.equal(detectStep([0, 1, 3, 6, 10], stats), NUM_ERROR);
    const repeated = emptyStepStats();
    addStep(repeated, 0);
    assert.equal(detectStep([5, 5], repeated), NUM_ERROR);
  });
});

describe("the prepared series", () => {
  it("fills a skipped step on the line between its neighbours, or with zero", () => {
    assert.deepEqual(series([1, 2, 4, 5, 6, 7], [10, 20, 40, 50, 60, 70]).values, [10, 20, 30, 40, 50, 60, 70]);
    assert.deepEqual(series([1, 2, 4, 5, 6, 7], [10, 20, 40, 50, 60, 70], 0).values, [10, 20, 0, 40, 50, 60, 70]);
  });

  it("fills a skipped calendar month in proportion to the months", () => {
    const times = [1, 2, 4, 5, 6, 7].map((month) => serialOfUtc(2023, month, 1));
    const prepared = series(times, [10, 20, 40, 50, 60, 70]);
    assert.deepEqual(prepared.values, [10, 20, 30, 40, 50, 60, 70]);
    assert.equal(prepared.timeline.last, serialOfUtc(2023, 7, 1));
  });

  it("combines values at one time by the aggregation", () => {
    const times = [1, 2, 2, 2, 3, 4, 5];
    const values = [1, 6, 2, 7, 3, 4, 5];
    const at = (aggregation: number): number => series(times, values, 1, aggregation).values[1] ?? Number.NaN;
    assert.deepEqual(
      [AGGREGATION.average, AGGREGATION.count, AGGREGATION.countA, AGGREGATION.max, AGGREGATION.median, AGGREGATION.min, AGGREGATION.sum].map(at),
      [5, 3, 3, 7, 6, 2, 15],
    );
    assert.deepEqual(series([1, 2, 2, 3, 4], [1, 6, 2, 3, 4], 1, AGGREGATION.median).values, [1, 4, 3, 4]);
  });

  it("orders the timeline, and ends the grid at the last time", () => {
    const prepared = series([3, 1, 2, 4], [30, 10, 20, 40]);
    assert.deepEqual(prepared.values, [10, 20, 30, 40]);
    assert.equal(prepared.timeline.last, 4);
  });

  it("is #DIV/0! under two points, #NUM! with over 30% of the grid filled (30% is allowed), and #NUM! for repeated times only", () => {
    assert.equal(prepareSeries([5], [1], 1, AGGREGATION.average), DIV_ZERO_ERROR);
    assert.equal(prepareSeries([5, ""], [1, 2], 1, AGGREGATION.average), DIV_ZERO_ERROR);
    assert.equal(typeof prepareSeries([1, 2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 5, 6, 10], 1, AGGREGATION.average), "object");
    assert.equal(prepareSeries([1, 2, 3, 4, 5, 6, 7], [1, 2, 3, 4, 5, 6, 11], 1, AGGREGATION.average), NUM_ERROR);
    assert.equal(prepareSeries([1, 2], [1, 1], 1, AGGREGATION.average), NUM_ERROR);
  });
});

/** Up to a quarter of the points, never the first, the last or two side by side. */
function droppedPoints(length: number, next: () => number): Set<number> {
  const limit = Math.floor(length / 4);
  return Array.from({ length: length - 2 }, (_, offset) => offset + 1).reduce((dropped, index) => {
    if (dropped.size < limit && !dropped.has(index - 1) && next() < 0.3) dropped.add(index);
    return dropped;
  }, new Set<number>());
}

describe("the prepared series over generated timelines", () => {
  // Daily, weekly, monthly, quarterly and yearly timelines of a straight line, a few points dropped and the
  // order shuffled: the grid gives the line back at every step, ending at the last time.
  const TIMELINES: ((start: number, index: number) => number)[] = [
    (start, index) => start + index,
    (start, index) => start + 7 * index,
    (start, index) => serialOfUtc(2000 + Math.floor(start / 5000), 1 + index, 1),
    (start, index) => serialOfUtc(2000 + Math.floor(start / 5000), 3 + 3 * index, 31),
    (start, index) => serialOfUtc(1990 + Math.floor(start / 5000) + index, 6, 15),
  ];

  it("fills dropped points back onto the line, in any order", () => {
    const next = stream(23);
    Array.from({ length: 400 }, (_, round) => {
      const length = 8 + Math.floor(next() * 20);
      const timeline = TIMELINES[round % TIMELINES.length] ?? ((start: number, index: number) => start + index);
      const start = 30000 + Math.floor(next() * 20000);
      const [level, slope] = [next() * 100, next() * 6 - 3];
      const times = Array.from({ length }, (_, index) => timeline(start, index));
      const dropped = droppedPoints(length, next);
      const kept = times.map((_, index) => index).filter((index) => !dropped.has(index));
      const order = kept.toSorted(() => next() - 0.5);
      const prepared = series(
        order.map((index) => times[index] ?? 0),
        order.map((index) => level + slope * index),
      );
      assert.equal(prepared.timeline.last, times.at(-1), JSON.stringify(times));
      assert.equal(prepared.values.length, length, JSON.stringify(times));
      prepared.values.forEach((value, index) => assert.ok(Math.abs(value - (level + slope * index)) < 1e-9, `${round}: ${value} at ${index}`));
    });
  });
});

describe("the pairs", () => {
  it("drop a text, boolean or blank cell's pair, text counting 1 under COUNTA and a blank 0 with zeros filled", () => {
    const pairs = (values: CellValue[], completion: number, aggregation: number): { times: number[]; values: number[] } => {
      const read = readPairs(values, [1, 2, 3, 4], completion, aggregation);
      assert.ok(!isSpreadsheetErrorValue(read));
      return { times: read.times, values: read.values };
    };
    assert.deepEqual(pairs([5, "x", true, ""], 1, AGGREGATION.average), { times: [1], values: [5] });
    assert.deepEqual(pairs([5, "x", true, ""], 1, AGGREGATION.countA), { times: [1, 2], values: [1, 1] });
    assert.deepEqual(pairs([5, "x", true, ""], 0, AGGREGATION.sum), { times: [1, 4], values: [5, 0] });
    const textTime = readPairs([1, 2, 3], [1, "x", 3], 1, AGGREGATION.average);
    assert.ok(!isSpreadsheetErrorValue(textTime));
    assert.deepEqual(textTime.times, [1, 3]);
  });

  it("are #N/A for different sizes, else the first error by position, a value's ahead of its time's", () => {
    assert.equal(readPairs([1, 2], [1], 1, AGGREGATION.average), NA_ERROR);
    assert.equal(readPairs([1, DIV_ZERO_ERROR, 3], [1, NUM_ERROR, VALUE_ERROR], 1, AGGREGATION.average), DIV_ZERO_ERROR);
    assert.equal(readPairs([1, 2, NA_ERROR], ["x", VALUE_ERROR, 3], 1, AGGREGATION.average), VALUE_ERROR);
  });
});
