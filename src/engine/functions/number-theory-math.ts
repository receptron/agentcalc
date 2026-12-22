/**
 * ISPRIME, FACTORINT, PRIMES, NEXTPRIME, TOTIENT, MODPOW and MODINV's rules, exact in BigInt, as sympy's
 * isprime, factorint, primerange, nextprime and totient and Python's pow(base, exp, mod) answer. Pure:
 * integers in, an integer, a list or null (no answer) out.
 */

const ZERO = 0n;
const ONE = 1n;
const TWO = 2n;

// Miller-Rabin with these bases is exact below 3.3·10²⁴ (Sorenson & Webster), past every integer read here.
const WITNESSES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n];
const SMALL_PRIMES = [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n, 43n, 47n];

/** base^exponent mod modulus for exponent ≥ 0 and modulus ≥ 1, by squaring. */
export function powerMod(base: bigint, exponent: bigint, modulus: bigint): bigint {
  const state = { result: ONE % modulus, base: ((base % modulus) + modulus) % modulus, exponent };
  while (state.exponent > ZERO) {
    if (state.exponent & ONE) state.result = (state.result * state.base) % modulus;
    state.base = (state.base * state.base) % modulus;
    state.exponent >>= ONE;
  }
  return state.result;
}

/** Whether odd n > 2 passes the strong probable-prime test to base `witness`. */
function strongProbablePrime(n: bigint, witness: bigint): boolean {
  const state = { odd: n - ONE, twos: 0 };
  while ((state.odd & ONE) === ZERO) [state.odd, state.twos] = [state.odd >> ONE, state.twos + 1];
  const start = powerMod(witness, state.odd, n);
  if (start === ONE || start === n - ONE) return true;
  const squares = Array.from({ length: state.twos - 1 }).reduce<bigint>((value) => (value === n - ONE ? value : (value * value) % n), start);
  return squares === n - ONE;
}

/** ISPRIME: whether n is prime; every n below 2 is not. */
export function isPrime(n: bigint): boolean {
  if (n < TWO) return false;
  const small = SMALL_PRIMES.find((prime) => n % prime === ZERO);
  if (small !== undefined) return n === small;
  return WITNESSES.every((witness) => strongProbablePrime(n, witness));
}

/** NEXTPRIME: the least prime above n (2 for every n below 2), as sympy.nextprime. */
export function nextPrime(n: bigint): bigint {
  if (n < TWO) return TWO;
  const state = { candidate: n % TWO === ZERO ? n + ONE : n + TWO };
  while (!isPrime(state.candidate)) state.candidate += TWO;
  return state.candidate;
}

// PRIMES sieves its range by the primes up to this, and tests what survives by Miller-Rabin past its square.
const SIEVE_PRIME_LIMIT = 65_536;
const SIEVE_LIMIT_SQUARE = BigInt(SIEVE_PRIME_LIMIT) ** TWO;

/** The primes up to `limit`, by Eratosthenes' sieve. */
export function sievingPrimes(limit: number): number[] {
  const composite = new Uint8Array(limit + 1);
  const primes: number[] = [];
  Array.from({ length: limit - 1 }, (_, k) => k + 2).forEach((n) => {
    if (composite[n] === 1) return;
    primes.push(n);
    for (let multiple = n * n; multiple <= limit; multiple += n) composite[multiple] = 1;
  });
  return primes;
}

const SIEVING_PRIMES = sievingPrimes(SIEVE_PRIME_LIMIT);

/** Marks the multiples of each sieving prime in lower..lower+span−1, the prime itself spared. */
function sievedSpan(lower: bigint, span: number): Uint8Array {
  const composite = new Uint8Array(span);
  SIEVING_PRIMES.forEach((prime) => {
    const big = BigInt(prime);
    const first = lower <= big ? big * big : ((lower + big - ONE) / big) * big;
    for (let k = Number(first - lower); k < span; k += prime) composite[k] = 1;
  });
  return composite;
}

/** The primes from `lower` ≥ 2 to `upper`, both included. */
export function primesBetween(lower: bigint, upper: bigint): bigint[] {
  if (lower > upper) return [];
  const span = Number(upper - lower) + 1;
  const composite = sievedSpan(lower, span);
  const survivors = Array.from({ length: span }, (_, k) => k)
    .filter((k) => composite[k] === 0)
    .map((k) => lower + BigInt(k));
  return survivors.filter((n) => n < SIEVE_LIMIT_SQUARE || isPrime(n));
}

/** The nonnegative gcd of two integers. */
export const greatestCommonDivisor = (a: bigint, b: bigint): bigint => (b === ZERO ? (a < ZERO ? -a : a) : greatestCommonDivisor(b, a % b));

/** One step of Pollard's rho with Brent's cycle finding: a factor of composite odd n, or null past `budget` steps. */
function rhoFactor(n: bigint, increment: bigint, budget: { steps: number }): bigint | null {
  const step = (x: bigint): bigint => (x * x + increment) % n;
  const state = { slow: TWO, fast: TWO, power: 1, length: 0, divisor: ONE };
  while (state.divisor === ONE) {
    if (state.length === state.power) [state.slow, state.power, state.length] = [state.fast, state.power * 2, 0];
    state.fast = step(state.fast);
    state.length += 1;
    budget.steps -= 1;
    if (budget.steps < 0) return null;
    state.divisor = greatestCommonDivisor(state.fast - state.slow, n);
  }
  return state.divisor === n ? n : state.divisor;
}

/** A proper factor of composite n, trying rho with increments 1, 2, …; null when the budget runs out. */
function properFactor(n: bigint, budget: { steps: number }): bigint | null {
  if (n % TWO === ZERO) return TWO;
  for (let increment = ONE; budget.steps > 0; increment += ONE) {
    const factor = rhoFactor(n, increment, budget);
    if (factor === null) return null;
    if (factor !== n) return factor;
  }
  return null;
}

// Rho's steps across one factorisation; a 64-bit n needs well under this.
const FACTOR_BUDGET = 2_000_000;

/** The prime factors of n ≥ 1 with repeats, unsorted, or null when they are not found within the budget. */
function primeFactors(n: bigint, budget: { steps: number }): bigint[] | null {
  if (n === ONE) return [];
  if (isPrime(n)) return [n];
  const factor = properFactor(n, budget);
  if (factor === null) return null;
  const [left, right] = [primeFactors(factor, budget), primeFactors(n / factor, budget)];
  return left === null || right === null ? null : [...left, ...right];
}

/** FACTORINT: n ≥ 1's primes in ascending order, each with its exponent, as sympy.factorint; null past the work budget. */
export function factorInteger(n: bigint): [bigint, number][] | null {
  const factors = primeFactors(n, { steps: FACTOR_BUDGET });
  if (factors === null) return null;
  const sorted = factors.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return sorted.reduce<[bigint, number][]>((pairs, prime) => {
    const last = pairs.at(-1);
    if (last && last[0] === prime) last[1] += 1;
    else pairs.push([prime, 1]);
    return pairs;
  }, []);
}

/** TOTIENT: Euler's φ(n) for n ≥ 1, the count of 1..n coprime to n; null past FACTORINT's budget. */
export function totient(n: bigint): bigint | null {
  const pairs = factorInteger(n);
  if (pairs === null) return null;
  return pairs.reduce((product, [prime, exponent]) => product * (prime - ONE) * prime ** BigInt(exponent - 1), ONE);
}

/** MODINV: the x in [0, modulus) with a·x ≡ 1, for modulus ≥ 1, as Python's pow(a, -1, m); null when gcd(a, m) ≠ 1. */
export function modularInverse(a: bigint, modulus: bigint): bigint | null {
  const state = { r: ((a % modulus) + modulus) % modulus, nextR: modulus, s: ONE, nextS: ZERO };
  while (state.nextR !== ZERO) {
    const quotient = state.r / state.nextR;
    [state.r, state.nextR] = [state.nextR, state.r - quotient * state.nextR];
    [state.s, state.nextS] = [state.nextS, state.s - quotient * state.nextS];
  }
  if (modulus === ONE) return ZERO;
  return state.r === ONE ? ((state.s % modulus) + modulus) % modulus : null;
}

/** MODPOW: base^exponent mod modulus in [0, modulus), modulus ≥ 1, as Python's pow; a negative exponent
 *  raises the inverse, null when there is none. */
export function modularPower(base: bigint, exponent: bigint, modulus: bigint): bigint | null {
  if (exponent >= ZERO) return powerMod(base, exponent, modulus);
  const inverse = modularInverse(base, modulus);
  return inverse === null ? null : powerMod(inverse, -exponent, modulus);
}
