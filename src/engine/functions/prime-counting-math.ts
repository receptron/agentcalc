/**
 * Pure prime counting for PRIMEPI, matching SymPy's primepi for integers through 10^11.
 */

const PRIMEPI_LIMIT = 100_000_000_000n;

// floor(floor(n/i)/p) = floor(n/(ip)), so only the distinct quotients need counts.
// Counts can exceed 32 bits but stay exact in a double throughout the sieve.
function sieve(n: number): number {
  const root = Math.floor(Math.sqrt(n));
  const small = Float64Array.from({ length: root + 1 }, (_, i) => i - 1);
  const large = Float64Array.from({ length: root + 1 }, (_, i) => (i === 0 ? 0 : Math.floor(n / i) - 1));
  small.forEach((countAtP, p) => {
    if (p < 2) return;
    const before = small[p - 1] ?? 0;
    if (countAtP === before) return;
    const end = Math.min(root, Math.floor(n / (p * p)));
    // Descending quotients keep the counts from before striking multiples of p.
    // Keep both hot loops indexed to avoid per-element callback overhead at PRIMEPI(10^11).
    for (let i = 1; i <= end; i++) {
      const index = i * p;
      const count = index <= root ? large[index] : small[Math.floor(n / index)];
      large[i] = (large[i] ?? 0) - ((count ?? 0) - before);
    }
    for (let j = root; j >= p * p; j--) small[j] = (small[j] ?? 0) - ((small[Math.floor(j / p)] ?? 0) - before);
  });
  return large[1] ?? 0;
}

/** The number of primes at most n, or null past the sieve's work limit. */
export const primePi = (n: bigint): number | null => (n > PRIMEPI_LIMIT ? null : n < 2n ? 0 : sieve(Number(n)));
