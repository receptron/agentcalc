/**
 * FORECAST.ETS's regular grid: rebuilt backwards from the last time, anchored on the run of regular steps
 * that covers most of the series; values near one node combined by the aggregation, and skipped nodes
 * filled on the line between their neighbours or with zero. Ported from `build_grid` in formulon's
 * `src/eval/ets_grid.cpp` (Apache-2.0, https://github.com/libraz/formulon); every arithmetic step is kept
 * in its order.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { compareBits, divZero, toUint32 } from "./etsBits";
import { addMonths, monthWalk, ymdOf } from "./etsCalendar";
import { mul, roundAway } from "./etsHoltWinters";
import { sortPairs } from "./etsSort";
import type { Timeline } from "./etsStep";

const MAX_ANCHOR_RUN = 20;
const MAX_GRID_NODES = 1000000;
const DBL_MAX = Number.MAX_VALUE;

/** How values at one node are combined, by the aggregation argument. */
export const AGGREGATION = { average: 1, count: 2, countA: 3, max: 4, median: 5, min: 6, sum: 7 } as const;

interface GridContext {
  timeline: Timeline;
  step: number;
  aggregation: number;
  completion: number;
  tolerance: number;
  half: number;
}

/** A node's time and value, the index of the first point it took, and the time recorded for it. */
interface Node {
  node: number;
  value: number;
  first: number;
  stored: number;
}

/** The most nodes a grid may hold. */
function gridCapacity(n: number, first: number, last: number, step: number): number {
  const byCount = Math.trunc((50 * n) / 35);
  const ceiling = Math.ceil(divZero(last - first, step));
  const base = compareBits(ceiling, MAX_GRID_NODES) === 1 ? Math.max(byCount, MAX_GRID_NODES) : toUint32(ceiling) + 1;
  const padded = base + (base > 54 ? Math.trunc(base / 5) : 10);
  return padded < MAX_GRID_NODES ? Math.min(byCount, padded) : byCount;
}

const isCountMode = (aggregation: number): boolean => aggregation === AGGREGATION.count || aggregation === AGGREGATION.countA;

/** The index of the first point at or above `lower`, going back from `end`. */
function groupFirst(times: readonly number[], end: number, lower: number): number {
  const at = { index: end };
  while (at.index > 0 && compareBits(lower, times[at.index - 1] ?? 0) !== 1) at.index -= 1;
  return at.index;
}

/** The median of values[first…end], which it sorts. */
function medianOf(values: number[], first: number, end: number): number {
  const count = end - first + 1;
  if (count > 1) sortPairs(values, null, first, end);
  if (count % 2 !== 0) return values[first + (count >> 1)] ?? 0;
  const middle = first + (count >> 1);
  return divZero((values[middle] ?? 0) + (values[middle - 1] ?? 0), 2);
}

/** values[first…end] combined, the sum and extreme taken from `end` back as formulon takes them. */
function combined(aggregation: number, values: number[], first: number, end: number): number | SpreadsheetError {
  const backwards = Array.from({ length: end - first }, (_, offset) => values[end - 1 - offset] ?? 0);
  const last = values[end] ?? 0;
  if (aggregation === AGGREGATION.average || aggregation === AGGREGATION.sum) {
    const sum = backwards.reduce((total, value) => total + value, last);
    return aggregation === AGGREGATION.average ? divZero(sum, end - first + 1) : sum;
  }
  if (isCountMode(aggregation)) return end - first + 1;
  if (aggregation === AGGREGATION.max || aggregation === AGGREGATION.min) {
    const want = aggregation === AGGREGATION.max ? -1 : 1;
    return backwards.reduce((extreme, value) => (compareBits(extreme, value) === want ? value : extreme), last);
  }
  return aggregation === AGGREGATION.median ? medianOf(values, first, end) : NUM_ERROR;
}

/** The points from `end` back while their time is at least `lower`, combined: the value and the group's first index. */
function aggregateGroup(
  context: GridContext,
  lower: number,
  end: number,
  times: readonly number[],
  values: number[],
): { value: number; first: number } | SpreadsheetError {
  if (end <= 0 || compareBits(lower, times[end - 1] ?? 0) === 1) return { value: isCountMode(context.aggregation) ? 1 : (values[end] ?? 0), first: end };
  const first = groupFirst(times, end, lower);
  const value = combined(context.aggregation, values, first, end);
  return isSpreadsheetErrorValue(value) ? value : { value, first };
}

/** The first index of the run of equal times ending at `index`. */
function groupStart(times: readonly number[], index: number): number {
  const at = { index };
  while (at.index > 0 && times[at.index - 1] === times[at.index]) at.index -= 1;
  return at.index;
}

/** The point nearest `node` among the groups from `index` back to `floorIndex`, and its distance. */
function nearestGroup(times: readonly number[], index: number, floorIndex: number, node: number): { at: number; distance: number } {
  const best = { at: index, distance: DBL_MAX, index };
  while (best.index >= floorIndex) {
    const distance = Math.abs(node - (times[best.index] ?? 0));
    if (compareBits(distance, best.distance) >= 0) break;
    Object.assign(best, { distance, at: best.index });
    if (best.index === 0) break;
    best.index = groupStart(times, best.index - 1);
  }
  return { at: best.at, distance: best.distance };
}

/** Runs of regular steps going back from the last group: for each run length (capped at 20), where the first
 *  such run starts, and the longest length; #NUM! when there is none. */
function regularRuns(context: GridContext, times: readonly number[]): { table: number[]; longest: number } | SpreadsheetError {
  const lastGroup = groupStart(times, times.length - 1);
  if (lastGroup <= 0) return NUM_ERROR;
  const runs = { table: Array.from({ length: MAX_ANCHOR_RUN + 1 }, () => -1), longest: 0, run: 0, start: -1, current: lastGroup };
  const record = (): void => {
    const length = Math.min(runs.run, MAX_ANCHOR_RUN);
    if ((runs.table[length] ?? 0) < 0) runs.table[length] = runs.start;
    if (length > runs.longest) runs.longest = length;
  };
  for (;;) {
    const previous = groupStart(times, runs.current - 1);
    stepRun(runs, Math.abs((times[runs.current] ?? 0) - (times[previous] ?? 0) - context.step) > context.tolerance, record);
    runs.current = previous;
    if (previous <= 0) break;
  }
  if (runs.run >= 2 && runs.run > runs.longest) record();
  if (runs.run === 1 && runs.longest === 0) [runs.table[2], runs.longest] = [(runs.table[2] ?? 0) < 0 ? runs.start : (runs.table[2] ?? 0), 2];
  return runs.run === 0 && runs.longest === 0 ? NUM_ERROR : { table: runs.table, longest: runs.longest };
}

/** One gap into the run being tracked: an irregular gap ends it, a regular one extends it. */
function stepRun(runs: { table: number[]; longest: number; run: number; start: number; current: number }, irregular: boolean, record: () => void): void {
  if (irregular) {
    if (runs.run >= 2 && runs.run > runs.longest) record();
    [runs.start, runs.run] = [-1, 0];
  } else if (runs.run === 0) [runs.run, runs.start] = [1, runs.current];
  else {
    runs.run += 1;
    if (runs.run < MAX_ANCHOR_RUN) return;
    if ((runs.table[MAX_ANCHOR_RUN] ?? 0) < 0) runs.table[MAX_ANCHOR_RUN] = runs.start;
    if (runs.longest <= MAX_ANCHOR_RUN - 1) runs.longest = MAX_ANCHOR_RUN;
    runs.start = -1;
  }
}

/** The run to anchor on: the one whose length times its reach toward the end is largest; #VALUE! when none. */
function anchorOf(times: readonly number[], runs: { table: number[]; longest: number }): number | SpreadsheetError {
  const last = times.at(-1) ?? 0;
  const span = last - (times[0] ?? 0);
  const lengths = Array.from({ length: Math.max(runs.longest - 1, 0) }, (_, offset) => runs.longest - offset);
  const best = lengths.reduce(
    (found, length) => {
      const start = runs.table[length] ?? -1;
      if (start < 0) return found;
      const score = mul(1 - divZero(last - (times[start] ?? 0), span), length);
      return compareBits(score, found.score) === 1 ? { score, anchor: start } : found;
    },
    { score: 0, anchor: -1 },
  );
  return best.anchor < 0 ? VALUE_ERROR : best.anchor;
}

/** The time `steps` grid steps from `from` toward `to`, the nearest whole step: by months on a calendar grid. */
function steppedToward(context: GridContext, from: number, to: number, roundingTo: number): number | SpreadsheetError {
  if (context.timeline.months >= 1) {
    const walk = monthWalk(context.timeline.months, from, to);
    return isSpreadsheetErrorValue(walk) ? walk : walk.node;
  }
  return mul(roundAway(divZero(roundingTo - from, context.step)), context.step) + from;
}

/** A node at `node` snapped to the nearest point within a tenth of a step, else kept with that point's time stored. */
function snapped(context: GridContext, times: readonly number[], from: number, floorIndex: number, node: number): { node: number; stored: number } {
  const nearest = nearestGroup(times, from, floorIndex, node);
  const time = times[nearest.at] ?? 0;
  return compareBits(nearest.distance, context.tolerance) === 1 ? { node, stored: time } : { node: time, stored: time };
}

/** The last grid node, anchored on the run of regular steps that covers most of the series. */
function lastNode(context: GridContext, times: readonly number[], values: number[]): Node | SpreadsheetError {
  const runs = regularRuns(context, times);
  if (isSpreadsheetErrorValue(runs)) return runs;
  const anchor = anchorOf(times, runs);
  if (isSpreadsheetErrorValue(anchor)) return anchor;
  const last = times.length - 1;
  const lastGroup = groupStart(times, last);
  const anchorTime = times[anchor] ?? 0;
  const target = lastGroup === anchor ? null : steppedToward(context, anchorTime, times[lastGroup] ?? 0, times[last] ?? 0);
  if (isSpreadsheetErrorValue(target)) return target;
  const place = target === null ? { node: times[last] ?? 0, stored: times[last] ?? 0 } : snapped(context, times, lastGroup, anchor, target);
  const group = aggregateGroup(context, place.node - context.half, last, times, values);
  return isSpreadsheetErrorValue(group) ? group : { node: place.node, value: group.value, first: group.first, stored: place.stored };
}

/** The node before `current`, the point group ending just before `pointer`, and the number of steps between them. */
function previousNode(
  context: GridContext,
  times: readonly number[],
  values: number[],
  pointer: number,
  current: number,
): (Node & { steps: number }) | SpreadsheetError {
  const groupFirstIndex = groupStart(times, pointer - 1);
  const previousTime = times[groupFirstIndex] ?? 0;
  const stepped = stepsBack(context, current, previousTime);
  if (isSpreadsheetErrorValue(stepped)) return stepped;
  const place = snapped(context, times, groupFirstIndex, 0, stepped.node);
  const group = aggregateGroup(context, place.node - context.half, pointer - 1, times, values);
  return isSpreadsheetErrorValue(group) ? group : { node: place.node, steps: stepped.steps, value: group.value, first: group.first, stored: place.stored };
}

/** The grid node nearest `previousTime` going back from `current`, and how many steps back it is. */
function stepsBack(context: GridContext, current: number, previousTime: number): { node: number; steps: number } | SpreadsheetError {
  if (context.timeline.months >= 1) {
    const walk = monthWalk(context.timeline.months, current, previousTime);
    return isSpreadsheetErrorValue(walk) ? walk : { node: walk.node, steps: -walk.count };
  }
  const oneBack = current - context.step;
  if (compareBits(oneBack - context.half, previousTime) !== 1) return { node: oneBack, steps: 1 };
  const steps = roundAway(divZero(current - previousTime, context.step));
  return { node: current - mul(steps, context.step), steps: toUint32(steps) };
}

/** The nodes skipped between `previous` and the node at `current` (value `currentValue`), newest first. */
function skippedNodes(context: GridContext, previous: Node & { steps: number }, current: number, currentValue: number): { time: number; value: number }[] {
  const difference = currentValue - previous.value;
  const skipped = Array.from({ length: previous.steps - 1 }, (_, index) => previous.steps - 1 - index);
  if (context.timeline.months > 0) {
    const date = ymdOf(current);
    return skipped.map((remaining) => {
      const time = addMonths(date, -context.timeline.months);
      return { time, value: context.completion === 1 ? divZero(mul(remaining, difference), previous.steps) + previous.value : 0 };
    });
  }
  const span = current - previous.node;
  const cursor = { time: current };
  return skipped.map(() => {
    cursor.time -= context.step;
    return { time: cursor.time, value: context.completion === 1 ? divZero(mul(cursor.time - previous.node, difference), span) + previous.value : 0 };
  });
}

/** The series rebuilt on a regular grid, oldest first, and how many of its nodes were filled. */
export function buildGrid(
  times: readonly number[],
  values: number[],
  timeline: Timeline,
  completion: number,
  aggregation: number,
): { times: number[]; values: number[]; missing: number } | SpreadsheetError {
  const context: GridContext = {
    timeline,
    step: timeline.step,
    aggregation,
    completion,
    tolerance: divZero(timeline.step, 10),
    half: divZero(timeline.step, 2),
  };
  const capacity = gridCapacity(times.length, times[0] ?? 0, times.at(-1) ?? 0, context.step);
  const grid: { times: number[]; values: number[]; missing: number } = { times: [], values: [], missing: 0 };
  const append = (time: number, value: number, real: boolean): boolean => {
    const room = capacity - 1 - grid.times.length;
    if (room < 0 || room > capacity) return false;
    grid.times.push(time);
    grid.values.push(value);
    if (!real) grid.missing += 1;
    return true;
  };
  const start = lastNode(context, times, values);
  if (isSpreadsheetErrorValue(start)) return start;
  if (!append(start.stored, start.value, true)) return NUM_ERROR;
  const failure = walkBack(context, { times, values, capacity }, start, append);
  if (failure) return failure;
  return { times: grid.times.toReversed(), values: grid.values.toReversed(), missing: grid.missing };
}

/** Appends every node before `start`, filling skipped ones; the error that stopped it, if any. */
function walkBack(
  context: GridContext,
  points: { times: readonly number[]; values: number[]; capacity: number },
  start: Node,
  append: (time: number, value: number, real: boolean) => boolean,
): SpreadsheetError | null {
  const { times, values, capacity } = points;
  const cursor = { node: start.node, value: start.value, pointer: start.first };
  while (cursor.pointer > 0) {
    const previous = previousNode(context, times, values, cursor.pointer, cursor.node);
    if (isSpreadsheetErrorValue(previous)) return previous;
    // More skipped nodes than the grid can hold would fail on the first one past it; stop before building them.
    if (previous.steps - 1 > capacity) return NUM_ERROR;
    const filled = previous.steps >= 2 ? skippedNodes(context, previous, cursor.node, cursor.value) : [];
    if (!filled.every(({ time, value }) => append(time, value, false))) return NUM_ERROR;
    if (!append(previous.stored, previous.value, true)) return NUM_ERROR;
    Object.assign(cursor, { node: previous.node, value: previous.value, pointer: previous.first });
  }
  return null;
}
