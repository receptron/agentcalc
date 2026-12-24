/**
 * Whether a fitted mean sits on its family's edge: within the rounding of the linear predictor, carried through
 * the link, of the edge (0 for the positive families, 0 and 1 for the binomial). The predictor's rounding is taken
 * as one ulp per term of the largest coefficient times the row's entries, so the rule reads the same in any units
 * of the columns once they are near 1. A maximum on the edge is not a fit the doubles resolve. Pure.
 */

/** The fit at one row: its design entries, the coefficients, the mean, and the family's and link's parts. */
export interface EdgeRow {
  entries: readonly number[];
  coefficients: readonly number[];
  mean: number;
  /** The mean's distance from the family's edge; Infinity for a family with none. */
  edgeDistance: (mean: number) => number;
  /** g′(μ) = dη/dμ. */
  linkSlope: (mean: number) => number;
}

const largestMagnitude = (values: readonly number[]): number => values.reduce((largest, value) => Math.max(largest, Math.abs(value)), 0);
const magnitudeSum = (values: readonly number[]): number => values.reduce((total, value) => total + Math.abs(value), 0);

/** The rounding the linear predictor at this row can carry. */
export const predictorRounding = (entries: readonly number[], coefficients: readonly number[]): number =>
  Number.EPSILON * coefficients.length * magnitudeSum(entries) * largestMagnitude(coefficients);

/** Whether the mean lies within the predictor's rounding of the edge, or its distance cannot be told. */
export function onEdge(row: EdgeRow): boolean {
  const distance = row.edgeDistance(row.mean);
  if (distance === Number.POSITIVE_INFINITY) return false;
  const reach = predictorRounding(row.entries, row.coefficients) / Math.abs(row.linkSlope(row.mean));
  return !(distance > reach);
}
