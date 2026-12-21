/**
 * Which unit coordinate vectors an SVD left-vector completion projects: the first `limit` coordinates whose estimated
 * residual is not below `least`, in coordinate order.
 */

/** The indices of the first `limit` estimates that are not below `least` (a NaN estimate is not below it). */
export function completionCandidates(estimates: readonly number[], least: number, limit: number): number[] {
  return estimates.reduce<number[]>((candidates, estimate, index) => {
    if (candidates.length < limit && !(estimate < least)) candidates.push(index);
    return candidates;
  }, []);
}
