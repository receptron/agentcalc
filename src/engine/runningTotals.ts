/** Each value's total with every value before it, added left to right. */
export function runningTotals(values: readonly number[]): number[] {
  const total = { sum: 0 };
  return values.map((value) => (total.sum += value));
}
