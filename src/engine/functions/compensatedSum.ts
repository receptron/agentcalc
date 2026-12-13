/**
 * Neumaier's compensated sum: each addition's rounding error is carried and added back at the end, so
 * values that cancel (1e16, −1e16, 3) or that round as they accumulate (1e15 ± 1) still sum to what
 * exact arithmetic rounds to. Pure.
 */

interface Running {
  sum: number;
  carried: number;
}

function addCompensated({ sum, carried }: Running, value: number): Running {
  const next = sum + value;
  const lost = Math.abs(sum) >= Math.abs(value) ? sum - next + value : value - next + sum;
  return { sum: next, carried: carried + lost };
}

export function compensatedSum(values: readonly number[]): number {
  const { sum, carried } = values.reduce(addCompensated, { sum: 0, carried: 0 });
  return sum + carried;
}
