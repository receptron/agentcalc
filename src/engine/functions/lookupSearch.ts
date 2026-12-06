/**
 * The searches Excel's lookups run, probe for probe, so an unsorted list answers what Excel answers.
 * Each takes `probe(i)`, the sign of (cell i - lookup value), or `FOREIGN` for a cell the lookup
 * value is not compared with. Ported from Formulon's src/eval/lookups/binary_search.h (see
 * THIRD_PARTY_NOTICES).
 */

/** What a probe answers for a cell of another kind than the lookup value. */
export const FOREIGN = 2;

export type Probe = (index: number) => number;

const NONE = -1;

/** Where the search stood when it ended: the equal cell it remembered (-1 for none) and its bounds. */
export interface SortedSearch {
  found: number;
  lo: number;
  hi: number;
}

const midpoint = (lo: number, hi: number): number => Math.floor((lo + hi) / 2);

/** A binary search of a list sorted ascending or `descending`, one probe per step. An equal probe is
 *  remembered and the search goes on toward the start of the order, or its end with `preferLast`. */
export function sortedSearch(count: number, descending: boolean, preferLast: boolean, probe: Probe): SortedSearch {
  const bounds = { lo: 0, hi: count - 1, found: NONE };
  while (bounds.lo <= bounds.hi) {
    const mid = midpoint(bounds.lo, bounds.hi);
    const sign = probe(mid);
    if (sign === 0) bounds.found = mid;
    const goesRight = sign === 0 ? preferLast : sign < 0 !== descending;
    if (goesRight) bounds.lo = mid + 1;
    else bounds.hi = mid - 1;
  }
  return bounds;
}

/** The first cell at or after `from` that is not foreign, and its sign; `count` when there is none. */
function nextComparable(from: number, count: number, probe: Probe): { at: number; sign: number } {
  const step = { at: from, sign: FOREIGN };
  while (step.at < count) {
    step.sign = probe(step.at);
    if (step.sign !== FOREIGN) return step;
    step.at += 1;
  }
  return step;
}

/** The last cell of the run of equal cells starting at `at`. */
function endOfEqualRun(at: number, count: number, probe: Probe): number {
  const end = { at };
  while (end.at + 1 < count && probe(end.at + 1) === 0) end.at += 1;
  return end.at;
}

interface ApproximateState {
  lo: number;
  hi: number;
  found: number;
  candidate: number;
  settled: number;
}

/** One step over a foreign probe at `mid`: the first comparable cell after it decides. */
function stepPastForeign(state: ApproximateState, mid: number, count: number, probe: Probe): void {
  const next = nextComparable(mid + 1, count, probe);
  if (next.at >= count || next.sign > 0) state.hi = mid - 1;
  else if (next.sign < 0) {
    state.candidate = next.at;
    state.lo = next.at + 1;
  } else state.settled = endOfEqualRun(next.at, count, probe);
}

/** One step over a comparable probe at `mid`: an equal or smaller cell moves right, a larger one left. */
function stepAt(state: ApproximateState, mid: number, sign: number): void {
  if (sign > 0) {
    state.hi = mid - 1;
    return;
  }
  if (sign === 0) state.found = mid;
  else state.candidate = mid;
  state.lo = mid + 1;
}

/** MATCH 1, LOOKUP, and VLOOKUP or HLOOKUP with TRUE: a binary search where an equal probe goes on
 *  right and a smaller one becomes the candidate. A foreign probe is looked past: the first
 *  comparable cell after it decides, and an equal one ends the search at the end of its run. -1 when
 *  nothing matches. */
export function approximateSearch(count: number, probe: Probe): number {
  const state: ApproximateState = { lo: 0, hi: count - 1, found: NONE, candidate: NONE, settled: NONE };
  while (state.lo <= state.hi && state.settled === NONE) {
    const mid = midpoint(state.lo, state.hi);
    const sign = probe(mid);
    if (sign === FOREIGN) stepPastForeign(state, mid, count, probe);
    else stepAt(state, mid, sign);
  }
  if (state.settled !== NONE) return state.settled;
  return state.found === NONE ? state.candidate : state.found;
}

/** MATCH -1: a scan over the comparable cells. An equal one answers at once, a larger one becomes the
 *  candidate, and the first smaller one stops the scan. */
export function descendingScan(count: number, probe: Probe): number {
  const scan = { candidate: NONE, index: 0 };
  for (; scan.index < count; scan.index += 1) {
    const sign = probe(scan.index);
    if (sign === 0) return scan.index;
    if (sign < 0) break;
    if (sign !== FOREIGN) scan.candidate = scan.index;
  }
  return scan.candidate;
}
