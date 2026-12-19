/**
 * The normal-inverse-gamma update's μn = (κ0·μ0 + n·x̄)/κn and βn's shift κ0·n·(x̄ − μ0)²/(2κn). Each keeps that plain
 * quotient wherever its numerator and denominator are finite. Where either overflows, or 0 meets an infinite factor,
 * the quotient is rebuilt from the weights κ0/κn and n/κn, both at most 1, and from the half gap x̄/2 − μ0/2, so no
 * product overflows unless the answer is near the largest double. Within a fraction of a unit of it, finite or not follows
 * the rebuilt quotient's rounding. Pure.
 */

const HALF = 0.5;

/** What one update reads: the prior's μ0 and κ0, the data's count and mean, and κn = κ0 + n as the update rounds it. */
export interface UpdateTerms {
  priorMean: number;
  priorKappa: number;
  count: number;
  dataMean: number;
  kappa: number;
}

const halfGap = ({ dataMean, priorMean }: UpdateTerms): number => HALF * dataMean - HALF * priorMean;

/** The plain quotient where both its parts are finite, else `rebuilt`'s answer. */
const plainOrRebuilt = (numerator: number, denominator: number, rebuilt: () => number): number =>
  Number.isFinite(numerator) && Number.isFinite(denominator) ? numerator / denominator : rebuilt();

/** `value` held between μ0 and x̄, where a weighted mean of the two lies; NaN stays NaN. */
function withinInputs(value: number, { priorMean, dataMean }: UpdateTerms): number {
  return Math.min(Math.max(value, Math.min(priorMean, dataMean)), Math.max(priorMean, dataMean));
}

/** 2·(μ0/2 + (n/κn)·h): μ0 + (n/κn)·(x̄ − μ0), clamped since its roundings can pass the largest of μ0 and x̄. */
const weightedMean = (terms: UpdateTerms): number => withinInputs(2 * (HALF * terms.priorMean + (terms.count / terms.kappa) * halfGap(terms)), terms);

/** 2n·(κ0/κn)·h²; at κ0 ≤ 1 κ0 meets h first, since κ0/κn alone can fall below the normal doubles. */
function weightedShift(terms: UpdateTerms): number {
  const { priorKappa, count, kappa } = terms;
  const half = halfGap(terms);
  // 2n comes before the second h so that no data gives 0, not 0 times an overflowed h².
  if (priorKappa > 1) return (priorKappa / kappa) * (2 * count) * half * half;
  return ((priorKappa * half) / kappa) * (2 * count) * half;
}

/** μn, as (κ0·μ0 + n·x̄)/κn wherever its numerator and denominator are finite. */
export function updatedMean(terms: UpdateTerms): number {
  const { priorMean, priorKappa, count, dataMean, kappa } = terms;
  return plainOrRebuilt(priorKappa * priorMean + count * dataMean, kappa, () => weightedMean(terms));
}

/** βn's shift, as κ0·n·(x̄ − μ0)²/(2κn) wherever its numerator and denominator are finite. */
export function updatedShift(terms: UpdateTerms): number {
  const { priorMean, priorKappa, count, dataMean, kappa } = terms;
  return plainOrRebuilt(priorKappa * count * (dataMean - priorMean) ** 2, 2 * kappa, () => weightedShift(terms));
}
