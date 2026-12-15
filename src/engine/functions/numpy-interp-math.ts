/**
 * numpy 2.5.5's `interp` (compiled_base.c's arr_interp) with its default left and right values, ported step
 * for step: each point's search starts from the previous point's index, as numpy's binary_search_with_guess
 * does, so knots holding NaN (an overflowed quantile) answer what numpy answers. Pure.
 */

// numpy's LIKELY_IN_CACHE_SIZE: how far from the guess the search first narrows to.
const NEAR = 8;
// Up to this many knots numpy searches them in a line.
const LINEAR_SEARCH_KNOTS = 4;

const knotAt = (knots: readonly number[], at: number): number => knots[at] ?? Number.NaN;

/** numpy's _linear_search from index 1. */
function linearSearch(key: number, knots: readonly number[]): number {
  const index = knots.findIndex((knot, at) => at >= 1 && !(key >= knot));
  return (index < 0 ? knots.length : index) - 1;
}

/** numpy's closing bisection between imin and imax. */
function bisect(key: number, knots: readonly number[], from: number, to: number): number {
  const bounds = { low: from, high: to };
  while (bounds.low < bounds.high) {
    const middle = bounds.low + Math.floor((bounds.high - bounds.low) / 2);
    if (key >= knotAt(knots, middle)) bounds.low = middle + 1;
    else bounds.high = middle;
  }
  return bounds.low - 1;
}

/** Below the guess: guess − 1 when the key reaches it, else a bisection below, narrowed when it can be. */
function searchBelow(key: number, knots: readonly number[], guess: number): number {
  if (!(key < knotAt(knots, guess - 1))) return guess - 1;
  const from = guess > NEAR && key >= knotAt(knots, guess - NEAR) ? guess - NEAR : 0;
  return bisect(key, knots, from, guess - 1);
}

/** At or above the guess: the guess or the next when the key falls before their successor, else a bisection. */
function searchAbove(key: number, knots: readonly number[], guess: number): number {
  if (key < knotAt(knots, guess + 1)) return guess;
  if (key < knotAt(knots, guess + 2)) return guess + 1;
  const to = guess < knots.length - NEAR - 1 && key < knotAt(knots, guess + NEAR) ? guess + NEAR : knots.length;
  return bisect(key, knots, guess + 2, to);
}

/** numpy's binary_search_with_guess: −1 below the first knot, the knot count above the last. */
function searchWithGuess(key: number, knots: readonly number[], guessed: number): number {
  const count = knots.length;
  if (key > knotAt(knots, count - 1)) return count;
  if (key < knotAt(knots, 0)) return -1;
  if (count <= LINEAR_SEARCH_KNOTS) return linearSearch(key, knots);
  const guess = Math.max(Math.min(guessed, count - 3), 1);
  return key < knotAt(knots, guess) ? searchBelow(key, knots, guess) : searchAbove(key, knots, guess);
}

/** Between knots j and j + 1: from knot j, or from j + 1 when that is NaN, as numpy retries. */
function between(x: number, knots: readonly number[], values: readonly number[], j: number): number {
  const [x0, x1, y0, y1] = [knotAt(knots, j), knotAt(knots, j + 1), knotAt(values, j), knotAt(values, j + 1)];
  const slope = (y1 - y0) / (x1 - x0);
  const ahead = slope * (x - x0) + y0;
  if (!Number.isNaN(ahead)) return ahead;
  const back = slope * (x - x1) + y1;
  return Number.isNaN(back) && y0 === y1 ? y0 : back;
}

function interpolatedAt(x: number, knots: readonly number[], values: readonly number[], j: number): number {
  const last = knots.length - 1;
  if (j < 0) return knotAt(values, 0);
  if (j > last) return knotAt(values, last);
  return j === last || knotAt(knots, j) === x ? knotAt(values, j) : between(x, knots, values, j);
}

/** np.interp(xs, knots, values) for at least one knot, as many values; the points in their given order. With one
 *  knot every point, NaN included, answers its value, numpy's left, right and match alike. */
export function numpyInterp(xs: readonly number[], knots: readonly number[], values: readonly number[]): number[] {
  if (knots.length === 1) return xs.map(() => knotAt(values, 0));
  const search = { j: 0 };
  return xs.map((x) => {
    if (Number.isNaN(x)) return x;
    search.j = searchWithGuess(x, knots, search.j);
    return interpolatedAt(x, knots, values, search.j);
  });
}
