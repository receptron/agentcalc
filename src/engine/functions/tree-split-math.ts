/**
 * scikit-learn 1.10.0's best splitter (`node_split_best` in sklearn/tree/_splitter.pyx, with the dense partitioner): the
 * features drawn without replacement by its xorshift generator, each sorted, every threshold between distinct values
 * tried, the first of greatest proxy improvement kept. A later feature replaces the best only when strictly better, so
 * which of two equally good features wins follows the seed, as in scikit-learn. Constant features found at a node are
 * remembered for its descendants, as scikit-learn remembers them, since that bookkeeping moves the draws. Pure.
 */

import { childrenImpurity, impurityImprovement, proxyImprovement, resetCriterion, updateCriterion, type CriterionState } from "./tree-criterion-math";
import { simultaneousSort } from "./tree-sort-math";

/** scikit-learn's FEATURE_THRESHOLD, a float32: values this close to the one before are not split between. */
const FEATURE_THRESHOLD = Math.fround(1e-7);
const XORSHIFT = [13, 17, 5] as const;
const RAND_R_MODULUS = 2 ** 31;
const DEFAULT_RAND_SEED = 1;

/** The splitter's working state, carried from node to node as scikit-learn's Splitter object carries it. */
export interface SplitterState {
  /** Each row's x values, rounded to float32 as scikit-learn stores X. */
  x: readonly (readonly number[])[];
  criterion: CriterionState;
  features: number[];
  constants: number[];
  values: number[];
  minLeaf: number;
  random: { state: number };
  /** What the fit may still spend before it gives up, each below zero once spent: class counts read at thresholds, rows sorted. */
  work: { left: number; sortable: number };
}

export const hasWork = (state: SplitterState): boolean => state.work.left >= 0 && state.work.sortable >= 0 && !state.criterion.logsSpent;

/** Charges a feature's sort of the node's rows; false once the rows sorted pass the limit. */
function spendSort(state: SplitterState, range: { start: number; end: number }): boolean {
  state.work.sortable -= range.end - range.start;
  return state.work.sortable >= 0;
}

export interface Split {
  feature: number;
  pos: number;
  threshold: number;
  impurityLeft: number;
  impurityRight: number;
  improvement: number;
}

/** scikit-learn's `our_rand_r`: one xorshift32 step, reduced below 2^31. */
function randR(random: { state: number }): number {
  const seed = random.state === 0 ? DEFAULT_RAND_SEED : random.state;
  const first = (seed ^ (seed << XORSHIFT[0])) >>> 0;
  const second = (first ^ (first >>> XORSHIFT[1])) >>> 0;
  random.state = (second ^ (second << XORSHIFT[2])) >>> 0;
  return random.state % RAND_R_MODULUS;
}

const randInt = (low: number, high: number, random: { state: number }): number => low + (randR(random) % (high - low));

function swapFeatures(features: number[], first: number, second: number): void {
  [features[first], features[second]] = [features[second] ?? 0, features[first] ?? 0];
}

/** Sorts the node's rows by one feature; whether that feature is constant there (within FEATURE_THRESHOLD). */
function sortByFeature(state: SplitterState, feature: number, start: number, end: number): boolean {
  state.criterion.samples.slice(start, end).forEach((row, at) => (state.values[start + at] = state.x[row]?.[feature] ?? 0));
  simultaneousSort(state.values, state.criterion.samples, start, end - start);
  return (state.values[end - 1] ?? 0) <= Math.fround((state.values[start] ?? 0) + FEATURE_THRESHOLD);
}

/** The next split position after `p`, skipping values within FEATURE_THRESHOLD of the one before. */
function nextPosition(state: SplitterState, p: number, end: number): number {
  const next = { at: p + 1 };
  while (next.at < end && (state.values[next.at] ?? 0) <= Math.fround((state.values[next.at - 1] ?? 0) + FEATURE_THRESHOLD)) next.at += 1;
  return next.at;
}

interface Best {
  proxy: number;
  feature: number;
  pos: number;
  threshold: number;
}

/** Tries every threshold of the sorted feature, keeping one only when its proxy improvement beats the best so far. */
function searchFeature(state: SplitterState, feature: number, range: { start: number; end: number }, best: Best): void {
  const p = { at: range.start, reset: false };
  while (p.at < range.end) {
    p.at = nextPosition(state, p.at, range.end);
    if (p.at === range.end || p.at - range.start < state.minLeaf || range.end - p.at < state.minLeaf) continue;
    state.work.left -= state.criterion.width;
    if (!hasWork(state)) return;
    // scikit-learn resets before the walk; resetting at the first paid threshold is the same walk, without class-wide copies for features that pay none.
    if (!p.reset) resetCriterion(state.criterion);
    p.reset = true;
    updateCriterion(state.criterion, p.at);
    const proxy = proxyImprovement(state.criterion);
    if (proxy > best.proxy) {
      const lastLeft = p.at - 1;
      Object.assign(best, { proxy, feature, pos: p.at, threshold: (state.values[lastLeft] ?? 0) / 2 + (state.values[p.at] ?? 0) / 2 });
    }
  }
}

/** Moves the rows going left (x ≤ threshold) ahead of the rest, swapping as scikit-learn's final partition swaps. */
function partitionRows(state: SplitterState, best: Best, range: { start: number; end: number }): void {
  const samples = state.criterion.samples;
  const marks = { start: range.start, end: range.end };
  while (marks.start < marks.end) {
    if ((state.x[samples[marks.start] ?? 0]?.[best.feature] ?? 0) <= best.threshold) marks.start += 1;
    else {
      marks.end -= 1;
      [samples[marks.start], samples[marks.end]] = [samples[marks.end] ?? 0, samples[marks.start] ?? 0];
    }
  }
}

/** Counters of the feature draw, named as scikit-learn names them. */
interface Draw {
  remaining: number;
  visited: number;
  foundConstants: number;
  drawnConstants: number;
  knownConstants: number;
  totalConstants: number;
}

const keepsDrawing = (draw: Draw, featureCount: number): boolean =>
  draw.remaining > draw.totalConstants && (draw.visited < featureCount || draw.visited <= draw.foundConstants + draw.drawnConstants);

/** One draw: a known constant is set aside, a newly constant feature is remembered, any other is searched. */
function drawFeature(state: SplitterState, draw: Draw, range: { start: number; end: number }, best: Best): void {
  draw.visited += 1;
  const drawn = randInt(draw.drawnConstants, draw.remaining - draw.foundConstants, state.random);
  if (drawn < draw.knownConstants) {
    swapFeatures(state.features, draw.drawnConstants, drawn);
    draw.drawnConstants += 1;
    return;
  }
  const at = drawn + draw.foundConstants;
  const feature = state.features[at] ?? 0;
  if (!spendSort(state, range)) return;
  if (sortByFeature(state, feature, range.start, range.end)) {
    swapFeatures(state.features, at, draw.totalConstants);
    draw.foundConstants += 1;
    draw.totalConstants += 1;
    return;
  }
  draw.remaining -= 1;
  swapFeatures(state.features, draw.remaining, at);
  searchFeature(state, feature, range, best);
}

/** Restores the known constants' order and records the newly found ones, as the next nodes expect them. */
function rememberConstants(state: SplitterState, draw: Draw): void {
  state.constants.slice(0, draw.knownConstants).forEach((feature, at) => (state.features[at] = feature));
  state.features
    .slice(draw.knownConstants, draw.knownConstants + draw.foundConstants)
    .forEach((feature, at) => (state.constants[draw.knownConstants + at] = feature));
}

/** The split's children and improvement, the criterion walked to the split as scikit-learn walks it afresh. */
function finishSplit(state: SplitterState, best: Best, range: { start: number; end: number }, impurity: number): Split {
  partitionRows(state, best, range);
  resetCriterion(state.criterion);
  updateCriterion(state.criterion, best.pos);
  const [impurityLeft, impurityRight] = childrenImpurity(state.criterion);
  const improvement = impurityImprovement(state.criterion, impurity, impurityLeft, impurityRight);
  return { feature: best.feature, pos: best.pos, threshold: best.threshold, impurityLeft, impurityRight, improvement };
}

/** The best split of samples[start, end), or null; and how many features are now known constant there. */
export function nodeSplit(
  state: SplitterState,
  range: { start: number; end: number },
  impurity: number,
  knownConstants: number,
): { split: Split | null; constants: number } {
  const featureCount = state.features.length;
  const draw: Draw = { remaining: featureCount, visited: 0, foundConstants: 0, drawnConstants: 0, knownConstants, totalConstants: knownConstants };
  const best: Best = { proxy: -Infinity, feature: 0, pos: range.end, threshold: 0 };
  while (hasWork(state) && keepsDrawing(draw, featureCount)) drawFeature(state, draw, range, best);
  const split = best.pos < range.end && hasWork(state) ? finishSplit(state, best, range, impurity) : null;
  rememberConstants(state, draw);
  return { split, constants: draw.totalConstants };
}
