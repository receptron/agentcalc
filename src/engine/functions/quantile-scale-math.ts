/**
 * SCALE's "quantile" and "quantile_normal": one column through scikit-learn 1.10.0's
 * QuantileTransformer(n_quantiles=1000, subsample=None, output_distribution="uniform" | "normal"), fitted
 * on the column itself. Pure.
 */

import { normalQuantile } from "./distribution-math";
import { numpyInterp } from "./numpy-interp-math";
import { sortedQuantile } from "./quantile-math";

export type QuantileOutput = "uniform" | "normal";

// scikit-learn's default n_quantiles, kept whatever the rows (1.10.0 no longer caps it at them).
const QUANTILE_COUNT = 1000;
const PERCENT = 100;
const HALF = 0.5;
// scikit-learn's BOUNDS_THRESHOLD: a normal output within it of an end quantile takes that end.
const BOUNDS_THRESHOLD = 1e-7;

/** np.linspace(0, 1, 1000): i times the step, the last exactly 1. */
const STEP = 1 / (QUANTILE_COUNT - 1);
const REFERENCES = Array.from({ length: QUANTILE_COUNT }, (_, index) => (index === QUANTILE_COUNT - 1 ? 1 : index * STEP));
const NEGATED_REFERENCES_REVERSED = REFERENCES.map((reference) => -reference).reverse();
/** The references as nanpercentile receives them: taken to percent, then divided back. */
const SHARES = REFERENCES.map((reference) => (reference * PERCENT) / PERCENT);

// np.spacing(1) is Number.EPSILON; scikit-learn clips the normal output where the inverse stays consistent.
const CLIP_SHARE = BOUNDS_THRESHOLD - Number.EPSILON;
const CLIP_LOW = normalQuantile(CLIP_SHARE);
const CLIP_HIGH = normalQuantile(1 - CLIP_SHARE);

interface Fitted {
  quantiles: number[];
  negatedReversed: number[];
}

function fitted(column: readonly number[]): Fitted {
  const sorted = column.toSorted((a, b) => a - b);
  const quantiles = SHARES.map((share) => sortedQuantile(sorted, share, "averaged_inverted_cdf"));
  return { quantiles, negatedReversed: quantiles.map((quantile) => -quantile).reverse() };
}

/** The mean of interpolating the column up the quantiles and down them, so a repeated quantile answers its
 *  middle; numpy interpolates the whole column in order, each search starting where the last ended. */
function interpolatedShares(column: readonly number[], { quantiles, negatedReversed }: Fitted): number[] {
  const up = numpyInterp(column, quantiles, REFERENCES);
  const down = numpyInterp(
    column.map((x) => -x),
    negatedReversed,
    NEGATED_REFERENCES_REVERSED,
  );
  return up.map((share, at) => HALF * (share - (down[at] ?? Number.NaN)));
}

const lowest = ({ quantiles }: Fitted): number => quantiles[0] ?? Number.NaN;
const highest = ({ quantiles }: Fitted): number => quantiles[QUANTILE_COUNT - 1] ?? Number.NaN;

/** The uniform output: the lowest quantile 0 and the highest 1, the lowest first when they are one. */
function uniformValue(x: number, share: number, fit: Fitted): number {
  if (x === lowest(fit)) return 0;
  return x === highest(fit) ? 1 : share;
}

/** scipy's norm.ppf: the infinities at exactly 0 and 1, NaN outside them (an overflowed share) and for NaN. */
function normalPpf(share: number): number {
  if (share === 0) return Number.NEGATIVE_INFINITY;
  if (share === 1) return Number.POSITIVE_INFINITY;
  return share > 0 && share < 1 ? normalQuantile(share) : Number.NaN;
}

/** The normal output: within BOUNDS_THRESHOLD of the lowest quantile 0, of the highest 1, then Φ⁻¹, clipped
 *  (NaN staying NaN, as np.clip keeps it). */
function normalValue(x: number, share: number, fit: Fitted): number {
  const bounded = x - BOUNDS_THRESHOLD < lowest(fit) ? 0 : x + BOUNDS_THRESHOLD > highest(fit) ? 1 : share;
  return Math.min(Math.max(normalPpf(bounded), CLIP_LOW), CLIP_HIGH);
}

/** The column (finite numbers, at least one) transformed to `output`. */
export function quantileScaled(column: readonly number[], output: QuantileOutput): number[] {
  const fit = fitted(column);
  const shares = interpolatedShares(column, fit);
  const valueOf = output === "uniform" ? uniformValue : normalValue;
  return column.map((x, at) => valueOf(x, shares[at] ?? Number.NaN, fit));
}
