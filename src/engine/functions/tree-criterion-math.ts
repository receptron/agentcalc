/**
 * The impurity criteria of scikit-learn 1.10.0's decision trees (sklearn/tree/_criterion.pyx), unweighted: Gini and
 * entropy over class counts, and squared error over sums of y. The sums move between the two children as the splitter
 * walks a sorted feature, added from the left or taken from the end, whichever is nearer, as scikit-learn moves them,
 * so a regression tree's rounding follows scikit-learn's. Pure.
 */

import { ddLog } from "./double-double-log-math";
import { ddOf, ddValue } from "./double-double-math";

export const TREE_CRITERIA = ["gini", "entropy", "log_loss", "squared_error"] as const;
export type TreeCriterion = (typeof TREE_CRITERIA)[number];

/** A node's sums and where the walk stands: `samples[start, pos)` on the left, `samples[pos, end)` on the right. */
export interface CriterionState {
  criterion: TreeCriterion;
  /** Each row's class index (classification) or value (regression). */
  y: readonly number[];
  /** The classes counted, or 1 for regression's one sum. */
  width: number;
  samples: number[];
  rows: number;
  start: number;
  end: number;
  pos: number;
  total: number[];
  left: number[];
  right: number[];
  squaresTotal: number;
  countNode: number;
  countLeft: number;
  countRight: number;
  /** The rounded natural logs taken so far, by argument. */
  logs: Map<number, number>;
}

export const isClassifying = (criterion: TreeCriterion): boolean => criterion !== "squared_error";

/** Adds (sign 1) or takes away (sign −1) one row's part of the sums. */
function move(state: CriterionState, sums: number[], row: number, sign: number): void {
  const value = state.y[row] ?? 0;
  if (isClassifying(state.criterion)) sums[value] = (sums[value] ?? 0) + sign;
  else sums[0] = (sums[0] ?? 0) + sign * value;
}

/** scikit-learn's `init`: the node's sums over samples[start, end) in their present order, then `reset`. */
export function initCriterion(state: CriterionState, start: number, end: number): void {
  Object.assign(state, { start, end, total: new Array<number>(state.width).fill(0), squaresTotal: 0, countNode: end - start });
  state.samples.slice(start, end).forEach((row) => {
    move(state, state.total, row, 1);
    const value = state.y[row] ?? 0;
    if (!isClassifying(state.criterion)) state.squaresTotal += value * value;
  });
  resetCriterion(state);
}

export function resetCriterion(state: CriterionState): void {
  Object.assign(state, { pos: state.start, left: new Array<number>(state.width).fill(0), right: [...state.total] });
  Object.assign(state, { countLeft: 0, countRight: state.countNode });
}

function reverseResetCriterion(state: CriterionState): void {
  Object.assign(state, { pos: state.end, right: new Array<number>(state.width).fill(0), left: [...state.total] });
  Object.assign(state, { countRight: 0, countLeft: state.countNode });
}

/** Moves samples[pos, newPos) to the left child, from whichever end is nearer. */
export function updateCriterion(state: CriterionState, newPos: number): void {
  if (newPos - state.pos <= state.end - newPos) {
    state.samples.slice(state.pos, newPos).forEach((row) => move(state, state.left, row, 1));
    state.countLeft += newPos - state.pos;
  } else {
    reverseResetCriterion(state);
    state.samples
      .slice(newPos, state.end)
      .reverse()
      .forEach((row) => move(state, state.left, row, -1));
    state.countLeft -= state.end - newPos;
  }
  state.countRight = state.countNode - state.countLeft;
  state.right = state.total.map((sum, at) => sum - (state.left[at] ?? 0));
  state.pos = newPos;
}

// A Map holds at most 2^24 entries, and many classes over many rows offer more shares than that; past this a log is taken afresh.
export const MAX_KEPT_LOGS = 2 ** 20;

/** ln x correctly rounded, kept in `logs` while it holds fewer than `room`. */
export function keptLn(logs: Map<number, number>, x: number, room = MAX_KEPT_LOGS): number {
  const known = logs.get(x);
  if (known !== undefined) return known;
  const ln = ddValue(ddLog(ddOf(x)));
  if (logs.size < room) logs.set(x, ln);
  return ln;
}

/** log₂ x as scikit-learn takes it, ln x / ln 2, with ln x correctly rounded; Math.log and some C libraries (macOS's) can be an ulp off. */
const log2 = (state: CriterionState, x: number): number => keptLn(state.logs, x) / Math.LN2;

/** The impurity of counts over `count` rows: Gini's 1 − Σp², or the entropy −Σp·log₂p. */
function classImpurity(state: CriterionState, counts: readonly number[], count: number): number {
  if (state.criterion === "gini") return 1 - counts.reduce((sum, each) => sum + each * each, 0) / (count * count);
  return counts.reduce((entropy, each) => (each > 0 ? entropy - (each / count) * log2(state, each / count) : entropy), 0);
}

const squaredError = (squares: number, sum: number, count: number): number => squares / count - (sum / count) ** 2;

export function nodeImpurity(state: CriterionState): number {
  if (isClassifying(state.criterion)) return classImpurity(state, state.total, state.countNode);
  return squaredError(state.squaresTotal, state.total[0] ?? 0, state.countNode);
}

/** The two children's impurities; squared error sums the left's squares afresh in sample order, as scikit-learn does. */
export function childrenImpurity(state: CriterionState): [number, number] {
  if (isClassifying(state.criterion)) {
    return [classImpurity(state, state.left, state.countLeft), classImpurity(state, state.right, state.countRight)];
  }
  const squaresLeft = state.samples.slice(state.start, state.pos).reduce((sum, row) => sum + (state.y[row] ?? 0) * (state.y[row] ?? 0), 0);
  return [
    squaredError(squaresLeft, state.left[0] ?? 0, state.countLeft),
    squaredError(state.squaresTotal - squaresLeft, state.right[0] ?? 0, state.countRight),
  ];
}

/** The quantity the splitter maximises: squared error's Σleft²/n_left + Σright²/n_right, else −(n·impurity) summed. */
export function proxyImprovement(state: CriterionState): number {
  if (!isClassifying(state.criterion)) {
    const [left, right] = [state.left[0] ?? 0, state.right[0] ?? 0];
    return (left * left) / state.countLeft + (right * right) / state.countRight;
  }
  const [left, right] = childrenImpurity(state);
  return -state.countRight * right - state.countLeft * left;
}

/** The weighted decrease in impurity a split gives, as a share of all the rows. */
export function impurityImprovement(state: CriterionState, parent: number, left: number, right: number): number {
  const node = state.countNode;
  return (node / state.rows) * (parent - (state.countRight / node) * right - (state.countLeft / node) * left);
}

/** The node's value: each class's share, or the mean. */
export const nodeValue = (state: CriterionState): number[] => state.total.map((sum) => sum / state.countNode);
