/**
 * Pure integer sequences for FIBONACCI, LUCAS and PARTITIONS, matching SymPy's fibonacci, lucas
 * and npartitions within the spreadsheet's exact range.
 */

const LAST_FIBONACCI = 78n;
const LAST_LUCAS = 76n;
const LAST_PARTITION = 299n;
const PENTAGONAL_COEFFICIENT = 3;

function sequence(n: bigint, limit: bigint, initial: bigint, negativeParity: bigint): bigint | null {
  const index = n < 0n ? -n : n;
  if (index > limit) return null;
  const [term] = Array.from({ length: Number(index) }).reduce<[bigint, bigint]>(([previous, current]) => [current, previous + current], [initial, 1n]);
  return n < 0n && index % 2n === negativeParity ? -term : term;
}

/** F(n), including negative indices, or null beyond the exact range. */
export const fibonacci = (n: bigint): bigint | null => sequence(n, LAST_FIBONACCI, 0n, 0n);

/** L(n), including negative indices, or null beyond the exact range. */
export const lucas = (n: bigint): bigint | null => sequence(n, LAST_LUCAS, 2n, 1n);

function nextPartition(previous: bigint[]): bigint {
  const n = previous.length;
  const state = { k: 1, sum: 0n };
  while (true) {
    const k = state.k++;
    const offset = (k * (PENTAGONAL_COEFFICIENT * k - 1)) / 2;
    if (offset > n) return state.sum;
    const pair = (previous[n - offset] ?? 0n) + (previous[n - offset - k] ?? 0n);
    state.sum += k % 2 === 1 ? pair : -pair;
  }
}

/** The partition count p(n) by Euler's pentagonal recurrence, or null beyond the exact range. */
export function partitions(n: bigint): bigint | null {
  if (n < 0n) return 0n;
  if (n > LAST_PARTITION) return null;
  const counts = [1n];
  Array.from({ length: Number(n) }).forEach(() => counts.push(nextPartition(counts)));
  return counts[Number(n)] ?? null;
}
