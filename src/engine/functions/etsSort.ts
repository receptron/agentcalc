/**
 * The sort FORECAST.ETS orders its timeline with, ported from `sort_pairs` in formulon's
 * `src/eval/ets_series.cpp` (Apache-2.0, https://github.com/libraz/formulon). Its order of equal keys is
 * part of the answer: it fixes the order values at one time are summed in, so it is kept step for step.
 */

import { compareBits } from "./etsBits";

const SELECTION_RUN = 8;

interface Range {
  lo: number;
  hi: number;
}

/** Sorts `keys` ascending over [lo, hi], permuting `values` (when given) alongside. */
export function sortPairs(keys: number[], values: number[] | null, lo: number, hi: number): void {
  const compare = (left: number, right: number): number => compareBits(keys[left] ?? 0, keys[right] ?? 0);
  const swap = (left: number, right: number): void => {
    [keys[left], keys[right]] = [keys[right] ?? 0, keys[left] ?? 0];
    if (values) [values[left], values[right]] = [values[right] ?? 0, values[left] ?? 0];
  };
  const stack: Range[] = [];
  const range: Range = { lo, hi };
  for (;;) {
    const next = range.hi - range.lo + 1 <= SELECTION_RUN ? selectionSort(range, compare, swap) : partitioned(range, stack, compare, swap);
    if (next) continue;
    const pending = stack.pop();
    if (!pending) return;
    Object.assign(range, pending);
  }
}

/** Moves the largest of [lo, hi] to the end, run after run; nothing left to sort in this range after. */
function selectionSort(range: Range, compare: (left: number, right: number) => number, swap: (left: number, right: number) => void): boolean {
  while (range.hi > range.lo) {
    const largest = { at: range.lo };
    for (let index = range.lo + 1; index <= range.hi; index += 1) if (compare(index, largest.at) > 0) largest.at = index;
    if (largest.at !== range.hi) swap(largest.at, range.hi);
    range.hi -= 1;
  }
  return false;
}

/** One partition around a median-of-three pivot: the smaller side stays in `range` (true), the larger is pushed. */
function partitioned(range: Range, stack: Range[], compare: (left: number, right: number) => number, swap: (left: number, right: number) => void): boolean {
  const { lo, hi } = range;
  const { loguy, higuy } = partition(lo, hi, compare, swap);
  if (higuy - lo >= hi - loguy) {
    if (lo < higuy) stack.push({ lo, hi: higuy });
    if (loguy < hi) range.lo = loguy;
    return loguy < hi;
  }
  if (loguy < hi) stack.push({ lo: loguy, hi });
  if (lo < higuy) range.hi = higuy;
  return lo < higuy;
}

function partition(
  lo: number,
  hi: number,
  compare: (left: number, right: number) => number,
  swap: (left: number, right: number) => void,
): { loguy: number; higuy: number } {
  const state = { mid: lo + Math.trunc((hi - lo + 1) / 2), loguy: lo, higuy: hi };
  if (compare(lo, state.mid) > 0) swap(lo, state.mid);
  if (compare(lo, hi) > 0) swap(lo, hi);
  if (compare(state.mid, hi) > 0) swap(state.mid, hi);
  for (;;) {
    if (state.mid > state.loguy) {
      state.loguy += 1;
      while (state.loguy < state.mid && compare(state.loguy, state.mid) <= 0) state.loguy += 1;
    }
    if (state.mid <= state.loguy) {
      state.loguy += 1;
      while (state.loguy <= hi && compare(state.loguy, state.mid) <= 0) state.loguy += 1;
    }
    state.higuy -= 1;
    while (state.higuy > state.mid && compare(state.higuy, state.mid) > 0) state.higuy -= 1;
    if (state.higuy < state.loguy) break;
    swap(state.loguy, state.higuy);
    if (state.higuy === state.mid) state.mid = state.loguy;
  }
  return { loguy: state.loguy, higuy: skipEqualToPivot(state, lo, compare) };
}

/** The inclusive end of the lower range, [lo, higuy], once the elements equal to the pivot are skipped. */
function skipEqualToPivot(state: { mid: number; higuy: number }, lo: number, compare: (left: number, right: number) => number): number {
  state.higuy += 1;
  if (state.mid < state.higuy) {
    state.higuy -= 1;
    while (state.higuy > state.mid && compare(state.higuy, state.mid) === 0) state.higuy -= 1;
  }
  if (state.mid >= state.higuy) {
    state.higuy -= 1;
    while (state.higuy > lo && compare(state.higuy, state.mid) === 0) state.higuy -= 1;
  }
  return state.higuy;
}
