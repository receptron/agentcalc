/**
 * Polynomials over the integers mod a small prime p (coefficients lowest degree first, each in 0 … p − 1,
 * no trailing zeros), and Berlekamp's factorization of a square-free monic polynomial there (Berlekamp 1967,
 * "Factoring polynomials over finite fields"; Knuth, TAOCP vol. 2, §4.6.2): the polynomials v with
 * v^p ≡ v (mod f) form a space whose dimension is the number of irreducible factors, and gcd(f, v − s) for
 * s in 0 … p − 1 splits f along them. p stays below 2^26, so every product is an exact double. Pure.
 */

export type ModularPolynomial = number[];

export const mod = (a: number, p: number): number => ((a % p) + p) % p;

/** a⁻¹ mod p, for a not a multiple of p. */
export function inverseMod(a: number, p: number): number {
  const state = { r0: mod(a, p), r1: p, s0: 1, s1: 0 };
  while (state.r1 !== 0) {
    const quotient = Math.floor(state.r0 / state.r1);
    [state.r0, state.r1] = [state.r1, state.r0 - quotient * state.r1];
    [state.s0, state.s1] = [state.s1, state.s0 - quotient * state.s1];
  }
  return mod(state.s0, p);
}

export function trimMod(f: readonly number[]): ModularPolynomial {
  const last = f.findLastIndex((c) => c !== 0);
  return f.slice(0, last + 1);
}

export const fromCoefficients = (f: readonly bigint[], p: number): ModularPolynomial =>
  trimMod(f.map((c) => Number(((c % BigInt(p)) + BigInt(p)) % BigInt(p))));

export function subtractMod(a: readonly number[], b: readonly number[], p: number): ModularPolynomial {
  return trimMod(Array.from({ length: Math.max(a.length, b.length) }, (_, k) => mod((a[k] ?? 0) - (b[k] ?? 0), p)));
}

export function addMod(a: readonly number[], b: readonly number[], p: number): ModularPolynomial {
  return trimMod(Array.from({ length: Math.max(a.length, b.length) }, (_, k) => mod((a[k] ?? 0) + (b[k] ?? 0), p)));
}

export function multiplyMod(a: readonly number[], b: readonly number[], p: number): ModularPolynomial {
  if (a.length === 0 || b.length === 0) return [];
  const product = Array.from({ length: a.length + b.length - 1 }, () => 0);
  a.forEach((x, i) => b.forEach((y, j) => (product[i + j] = mod((product[i + j] ?? 0) + x * y, p))));
  return trimMod(product);
}

export const scaleMod = (a: readonly number[], factor: number, p: number): ModularPolynomial => trimMod(a.map((c) => mod(c * factor, p)));

/** The quotient and remainder of a by b ≠ 0. */
export function divideMod(a: readonly number[], b: readonly number[], p: number): { quotient: ModularPolynomial; remainder: ModularPolynomial } {
  const remainder = [...a];
  const inverse = inverseMod(b.at(-1) ?? 1, p);
  const quotient = Array.from({ length: Math.max(a.length - b.length + 1, 0) }, () => 0);
  for (let shift = a.length - b.length; shift >= 0; shift -= 1) {
    const factor = mod((remainder[shift + b.length - 1] ?? 0) * inverse, p);
    quotient[shift] = factor;
    b.forEach((c, k) => (remainder[shift + k] = mod((remainder[shift + k] ?? 0) - factor * c, p)));
  }
  return { quotient: trimMod(quotient), remainder: trimMod(remainder) };
}

export const monicMod = (f: readonly number[], p: number): ModularPolynomial => (f.length === 0 ? [] : scaleMod(f, inverseMod(f.at(-1) ?? 1, p), p));

/** The monic gcd. */
export function gcdMod(a: readonly number[], b: readonly number[], p: number): ModularPolynomial {
  const state = { a: monicMod(a, p), b: monicMod(b, p) };
  while (state.b.length > 0) [state.a, state.b] = [state.b, monicMod(divideMod(state.a, state.b, p).remainder, p)];
  return state.a;
}

// The largest prime below 2^26, so every product of two residues is an exact double.
export const COPRIMALITY_PRIME = 67108859;

// The next prime below it: a pair whose gcd modulo the first keeps a factor the integers do not share is tried again.
const SECOND_COPRIMALITY_PRIME = 67108837;

/** Whether integer polynomials a and b are proved coprime modulo the prime p: a common factor over the integers stays
 *  one modulo a prime dividing neither leading coefficient, so a constant gcd there proves them coprime. */
function provedCoprimeModulo(a: readonly bigint[], b: readonly bigint[], p: number): boolean {
  const [left, right] = [fromCoefficients(a, p), fromCoefficients(b, p)];
  return left.length === a.length && right.length === b.length && gcdMod(left, right, p).length === 1;
}

/** Whether integer polynomials a and b are proved coprime modulo COPRIMALITY_PRIME or the prime below it. False where
 *  neither can tell. */
export const integersProvedCoprime = (a: readonly bigint[], b: readonly bigint[]): boolean =>
  [COPRIMALITY_PRIME, SECOND_COPRIMALITY_PRIME].some((p) => provedCoprimeModulo(a, b, p));

/** s and t with s·a + t·b ≡ 1 (mod p), for a and b coprime mod p. */
export function bezoutMod(a: readonly number[], b: readonly number[], p: number): { s: ModularPolynomial; t: ModularPolynomial } {
  const state: Record<"r0" | "r1" | "s0" | "s1" | "t0" | "t1", ModularPolynomial> = { r0: trimMod(a), r1: trimMod(b), s0: [1], s1: [], t0: [], t1: [1] };
  while (state.r1.length > 0) {
    const { quotient, remainder } = divideMod(state.r0, state.r1, p);
    [state.r0, state.r1] = [state.r1, remainder];
    [state.s0, state.s1] = [state.s1, subtractMod(state.s0, multiplyMod(quotient, state.s1, p), p)];
    [state.t0, state.t1] = [state.t1, subtractMod(state.t0, multiplyMod(quotient, state.t1, p), p)];
  }
  const inverse = inverseMod(state.r0[0] ?? 1, p);
  return { s: scaleMod(state.s0, inverse, p), t: scaleMod(state.t0, inverse, p) };
}

export const derivativeMod = (f: readonly number[], p: number): ModularPolynomial => trimMod(f.slice(1).map((c, k) => mod(c * (k + 1), p)));

/** x^p mod f, by repeated squaring. */
function xToThePMod(f: readonly number[], p: number): ModularPolynomial {
  const state: { result: ModularPolynomial; base: ModularPolynomial; exponent: number } = { result: [1], base: divideMod([0, 1], f, p).remainder, exponent: p };
  while (state.exponent > 0) {
    if (state.exponent % 2 === 1) state.result = divideMod(multiplyMod(state.result, state.base, p), f, p).remainder;
    state.base = divideMod(multiplyMod(state.base, state.base, p), f, p).remainder;
    state.exponent = Math.floor(state.exponent / 2);
  }
  return state.result;
}

/** The rows of Q − I: row i the coefficients of x^(ip) mod f, less x^i. */
function berlekampRows(f: readonly number[], p: number): number[][] {
  const n = f.length - 1;
  const step = xToThePMod(f, p);
  const powers = Array.from({ length: n }).reduce<number[][]>(
    (rows, _, i) => [...rows, i === 0 ? [1] : divideMod(multiplyMod(rows[i - 1] ?? [1], step, p), f, p).remainder],
    [],
  );
  return powers.map((row, i) => Array.from({ length: n }, (_, j) => mod((row[j] ?? 0) - (i === j ? 1 : 0), p)));
}

/** A basis of the vectors v with v·rows = 0 (mod p), by Gaussian elimination on the transpose. */
function leftNullSpace(rows: number[][], p: number): number[][] {
  const n = rows.length;
  const matrix = Array.from({ length: n }, (_, j) => Array.from({ length: n }, (_, i) => rows[i]?.[j] ?? 0));
  const pivots: number[] = [];
  const state = { row: 0 };
  for (let column = 0; column < n && state.row < n; column += 1) {
    const found = matrix.findIndex((line, r) => r >= state.row && (line[column] ?? 0) !== 0);
    if (found < 0) continue;
    [matrix[state.row], matrix[found]] = [matrix[found] ?? [], matrix[state.row] ?? []];
    const pivotRow = matrix[state.row] ?? [];
    const inverse = inverseMod(pivotRow[column] ?? 1, p);
    pivotRow.forEach((value, k) => (pivotRow[k] = mod(value * inverse, p)));
    matrix.forEach((line, r) => {
      const factor = line[column] ?? 0;
      if (r !== state.row && factor !== 0) line.forEach((value, k) => (line[k] = mod(value - factor * (pivotRow[k] ?? 0), p)));
    });
    pivots.push(column);
    state.row += 1;
  }
  const free = Array.from({ length: n }, (_, k) => k).filter((k) => !pivots.includes(k));
  return free.map((freeColumn) => {
    const vector = Array.from({ length: n }, (_, k): number => (k === freeColumn ? 1 : 0));
    pivots.forEach((column, r) => (vector[column] = mod(-(matrix[r]?.[freeColumn] ?? 0), p)));
    return vector;
  });
}

/** How many irreducible factors a square-free monic f has mod p, and its Berlekamp basis. */
export function berlekampBasis(f: readonly number[], p: number): number[][] {
  return leftNullSpace(berlekampRows(f, p), p);
}

/** One split of the factors by gcd(u, v − s), until there are `count` of them. */
function splitBy(factors: ModularPolynomial[], vector: readonly number[], count: number, p: number): ModularPolynomial[] {
  const result = [...factors];
  for (let index = 0; index < result.length && result.length < count; index += 1) {
    for (let s = 0; s < p && result.length < count; s += 1) {
      const u = result[index] ?? [];
      const g = gcdMod(u, subtractMod(trimMod(vector), [s], p), p);
      if (g.length > 1 && g.length < u.length) result.splice(index, 1, g, divideMod(u, g, p).quotient);
    }
  }
  return result;
}

/** The monic irreducible factors of a square-free monic f mod p. */
export function berlekampFactors(f: readonly number[], p: number): ModularPolynomial[] {
  const basis = berlekampBasis(f, p);
  return basis.reduce<ModularPolynomial[]>((factors, vector) => splitBy(factors, vector, basis.length, p), [trimMod(f)]);
}
