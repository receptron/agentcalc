// An exact oracle for powers of two: a double as an integer times a power of two (BigInt), and such a
// value rounded once to the nearest double, ties to even, subnormal numbers included; and the exact
// determinant of a matrix of doubles. It shares no code with the engine, so a test can hold the engine to it.

export interface Dyadic {
  /** The value is integer · 2^power. */
  readonly integer: bigint;
  readonly power: number;
}

const MANTISSA_BITS = 52;
const EXPONENT_BIAS = 1075;
const SMALLEST_POWER = -1074;
const SMALLEST_NORMAL_EXPONENT = -1022;
const LARGEST_EXPONENT = 1023;
const PRECISION = 53;

/** A finite double exactly as integer · 2^power. */
export function dyadicOf(value: number): Dyadic {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const sign = bits >> 63n === 1n ? -1n : 1n;
  const field = Number((bits >> 52n) & 0x7ffn);
  const fraction = bits & ((1n << 52n) - 1n);
  if (field === 0) return { integer: sign * fraction, power: SMALLEST_POWER };
  return { integer: sign * (fraction | (1n << BigInt(MANTISSA_BITS))), power: field - EXPONENT_BIAS };
}

const bitLength = (value: bigint): number => value.toString(2).length;

/** `integer` >> `drop`, rounded to nearest, ties to even (drop may be 0 or less: no rounding). */
function roundedShift(integer: bigint, drop: number): bigint {
  if (drop <= 0) return integer << BigInt(-drop);
  if (drop > bitLength(integer) + 1) return 0n;
  const quotient = integer >> BigInt(drop);
  const remainder = integer - (quotient << BigInt(drop));
  const half = 1n << BigInt(drop - 1);
  const up = remainder > half || (remainder === half && (quotient & 1n) === 1n);
  return up ? quotient + 1n : quotient;
}

/** The double nearest integer · 2^power, rounded once; Infinity past the largest number, a signed 0 below half the smallest. */
export function roundedToDouble({ integer, power }: Dyadic): number {
  if (integer === 0n) return 0;
  const sign = integer < 0n ? -1 : 1;
  const magnitude = integer < 0n ? -integer : integer;
  const topExponent = bitLength(magnitude) - 1 + power;
  const keptPower = topExponent >= SMALLEST_NORMAL_EXPONENT ? topExponent - (PRECISION - 1) : SMALLEST_POWER;
  const kept = roundedShift(magnitude, keptPower - power);
  if (kept === 0n) return sign < 0 ? -0 : 0;
  if (bitLength(kept) - 1 + keptPower > LARGEST_EXPONENT) return sign * Number.POSITIVE_INFINITY;
  return sign * Number(kept) * 2 ** keptPower;
}

/** `value` · 2^`exponent`, rounded once; a zero keeps its sign. */
export const exactlyTimesPowerOfTwo = (value: number, exponent: number): number => {
  if (value === 0) return value;
  const { integer, power } = dyadicOf(value);
  return roundedToDouble({ integer, power: power + exponent });
};

/** Dyadic values over one power: each integer · 2^power, power the smallest among them. */
function onCommonPower(values: readonly Dyadic[]): { integers: bigint[]; power: number } {
  const power = Math.min(...values.map((value) => value.power));
  return { integers: values.map((value) => value.integer << BigInt(value.power - power)), power };
}

/** The determinant of an integer matrix, exactly: Bareiss elimination, every division exact. */
function integerDeterminant(matrix: bigint[][]): bigint {
  const rows = matrix.map((row) => [...row]);
  const state = { sign: 1n, previous: 1n };
  const singular = rows.some((_, k) => {
    const pivotRow = rows.findIndex((row, r) => r >= k && row[k] !== 0n);
    if (pivotRow < 0) return true;
    if (pivotRow !== k) [rows[k], rows[pivotRow]] = [rows[pivotRow] ?? [], rows[k] ?? []];
    if (pivotRow !== k) state.sign = -state.sign;
    const pivot = rows[k] ?? [];
    rows.slice(k + 1).forEach((row) => {
      row.forEach((value, c) => {
        if (c > k) row[c] = (value * (pivot[k] ?? 0n) - (row[k] ?? 0n) * (pivot[c] ?? 0n)) / state.previous;
      });
    });
    state.previous = pivot[k] ?? 1n;
    return false;
  });
  return singular ? 0n : state.sign * (rows[rows.length - 1]?.[rows.length - 1] ?? 1n);
}

/** The exact determinant of a square matrix of finite doubles. */
export function exactDeterminant(matrix: readonly (readonly number[])[]): Dyadic {
  const size = matrix.length;
  const { integers, power } = onCommonPower(matrix.flat().map(dyadicOf));
  const rows = Array.from({ length: size }, (_, r) => integers.slice(r * size, (r + 1) * size));
  return { integer: integerDeterminant(rows), power: power * size };
}

/** |`left` − `right`|, exactly. */
export function distance(left: Dyadic, right: Dyadic): Dyadic {
  const { integers, power } = onCommonPower([left, right]);
  const difference = (integers[0] ?? 0n) - (integers[1] ?? 0n);
  return { integer: difference < 0n ? -difference : difference, power };
}

/** `left` + `right`, exactly. */
export function exactSum(left: Dyadic, right: Dyadic): Dyadic {
  const { integers, power } = onCommonPower([left, right]);
  return { integer: (integers[0] ?? 0n) + (integers[1] ?? 0n), power };
}

/** Whether `left` ≤ `right`. */
export function atMost(left: Dyadic, right: Dyadic): boolean {
  const { integers } = onCommonPower([left, right]);
  return (integers[0] ?? 0n) <= (integers[1] ?? 0n);
}

/** `left` · `right`, exactly. */
export function exactProduct(left: number, right: number): Dyadic {
  const [u, v] = [dyadicOf(left), dyadicOf(right)];
  return { integer: u.integer * v.integer, power: u.power + v.power };
}

/** start + Σ uₖ·vₖ, exactly. */
export const exactSumOfProducts = (start: number, u: readonly number[], v: readonly number[]): Dyadic =>
  u.reduce((sum, entry, at) => exactSum(sum, exactProduct(entry, v[at] ?? 0)), dyadicOf(start));

// Bits kept below the quotient before the sticky bit: far more than a double's 53 plus a ties guard.
const QUOTIENT_GUARD_BITS = 128;

/** `value` / `divisor` for a positive integer divisor, rounded once: the quotient's lost remainder kept as a sticky bit. */
export function roundedQuotient({ integer, power }: Dyadic, divisor: number): number {
  const scaled = integer << BigInt(QUOTIENT_GUARD_BITS);
  const quotient = scaled / BigInt(divisor);
  const inexact = quotient * BigInt(divisor) !== scaled;
  const sticky = inexact ? (scaled < 0n ? -1n : 1n) : 0n;
  return roundedToDouble({ integer: quotient * 2n + sticky, power: power - QUOTIENT_GUARD_BITS - 1 });
}

/** The mean of finite doubles, its exact sum divided once and rounded once. */
export const exactMean = (values: readonly number[]): number =>
  roundedQuotient(
    values.reduce<Dyadic>((sum, value) => exactSum(sum, dyadicOf(value)), { integer: 0n, power: 0 }),
    values.length,
  );
