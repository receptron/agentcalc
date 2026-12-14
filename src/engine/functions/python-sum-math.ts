/**
 * Python's built-in sum over floats (CPython 3.12 and later): Neumaier's compensated sum in the order given,
 * the compensation added once at the end when it is finite. Pure.
 */

interface Running {
  total: number;
  compensation: number;
}

function addTerm({ total, compensation }: Running, term: number): Running {
  const next = total + term;
  const lost = Math.abs(total) >= Math.abs(term) ? total - next + term : term - next + total;
  return { total: next, compensation: compensation + lost };
}

/** The values summed as Python's sum() sums floats. */
export function pythonSum(values: readonly number[]): number {
  const { total, compensation } = values.reduce(addTerm, { total: 0, compensation: 0 });
  return compensation !== 0 && Number.isFinite(compensation) ? total + compensation : total;
}
