/**
 * Double-double arithmetic: a number carried as an unevaluated sum hi + lo of two doubles, about 32 digits.
 * The power series of the Airy, Fresnel and Dawson functions alternate or cancel by up to e^36, and summed
 * in these pairs they keep a double's worth of digits after the cancellation. Built on Knuth's TwoSum and
 * Dekker's TwoProduct (Dekker 1971, "A floating-point technique for extending the available precision").
 * Domain: every operand and product below 2^500 in magnitude and, but for 0, above 2^−500, since Veltkamp's split
 * multiplies by 2^27 and squares its halves; the special functions' values and phases stay far inside it.
 */

/** hi + lo, with |lo| at most half a unit in the last place of hi. */
export interface DoubleDouble {
  hi: number;
  lo: number;
}

// Veltkamp's splitter for doubles: 2^27 + 1.
const SPLITTER = 134217729;

/** p and q as their sum's double and the rounding error, exactly (Knuth's TwoSum). */
export function twoSum(p: number, q: number): [number, number] {
  const sum = p + q;
  const back = sum - p;
  return [sum, p - (sum - back) + (q - back)];
}

/** p into a high and a low half whose products are exact. */
function split(p: number): [number, number] {
  const scaled = SPLITTER * p;
  const high = scaled - (scaled - p);
  return [high, p - high];
}

/** The rounding error of p·q, given its double `product`, exactly (Dekker's TwoProduct, without the pair). */
export function productError(p: number, q: number, product: number): number {
  const [ph, pl] = split(p);
  const [qh, ql] = split(q);
  return ph * qh - product + ph * ql + pl * qh + pl * ql;
}

/** p·q as its double and the rounding error, exactly (Dekker's TwoProduct). */
export function twoProduct(p: number, q: number): [number, number] {
  const product = p * q;
  return [product, productError(p, q, product)];
}

/** hi + lo renormalised, for |hi| ≥ |lo|. */
function quickTwoSum(hi: number, lo: number): DoubleDouble {
  const sum = hi + lo;
  return { hi: sum, lo: lo - (sum - hi) };
}

export const ddOf = (value: number): DoubleDouble => ({ hi: value, lo: 0 });

export const ddValue = (value: DoubleDouble): number => value.hi + value.lo;

export function ddAdd(a: DoubleDouble, b: DoubleDouble): DoubleDouble {
  const [sum, error] = twoSum(a.hi, b.hi);
  return quickTwoSum(sum, error + a.lo + b.lo);
}

export const ddNegate = (a: DoubleDouble): DoubleDouble => ({ hi: -a.hi, lo: -a.lo });

export function ddMultiply(a: DoubleDouble, b: DoubleDouble): DoubleDouble {
  const [product, error] = twoProduct(a.hi, b.hi);
  return quickTwoSum(product, error + a.hi * b.lo + a.lo * b.hi);
}

/** a / d for a double d. */
export function ddDivideBy(a: DoubleDouble, d: number): DoubleDouble {
  const quotient = a.hi / d;
  const [product, error] = twoProduct(quotient, d);
  return quickTwoSum(quotient, (a.hi - product - error + a.lo) / d);
}

/** a / b for pairs, by long division: three quotient digits, each from what the last left over. */
export function ddDivide(a: DoubleDouble, b: DoubleDouble): DoubleDouble {
  const first = a.hi / b.hi;
  const rest = ddAdd(a, ddNegate(ddMultiply(ddOf(first), b)));
  const second = rest.hi / b.hi;
  const third = ddAdd(rest, ddNegate(ddMultiply(ddOf(second), b))).hi / b.hi;
  return ddAdd(quickTwoSum(first, second), ddOf(third));
}

/** p·q exactly, as a pair. */
export function ddProduct(p: number, q: number): DoubleDouble {
  const [hi, lo] = twoProduct(p, q);
  return { hi, lo };
}

/** √x for x > 0, the double's root corrected by one Newton step in pairs. */
export function ddSqrt(x: number): DoubleDouble {
  const root = Math.sqrt(x);
  const [square, error] = twoProduct(root, root);
  return quickTwoSum(root, (x - square - error) / (2 * root));
}

// 2π as three doubles, so that a large phase reduces with its low bits intact (Cody & Waite's method).
const TWO_PI_PARTS = [6.283185307179586, 2.4492935982947064e-16, -5.989539619436679e-33] as const;

/** 2π as a pair. */
export const TWO_PI_PAIR: DoubleDouble = { hi: TWO_PI_PARTS[0], lo: TWO_PI_PARTS[1] };

/** a − q·2π for the whole q nearest a/2π as a double; past 2^53 that q is only near, and leaves a few turns over. */
function lessTurns(a: DoubleDouble): DoubleDouble {
  const q = Math.round(a.hi / TWO_PI_PARTS[0]);
  const [first, second, third] = TWO_PI_PARTS;
  const lessFirst = ddAdd(a, ddNegate(ddProduct(q, first)));
  return ddAdd(ddAdd(lessFirst, ddNegate(ddProduct(q, second))), ddOf(-q * third));
}

// A pass subtracts in pairs, which hold about 2^−106 of |a|, so the remainder is known to that: past 2^70 that is
// more than 2^−36, too coarse for a phase, and NaN is the answer.
export const REDUCIBLE_BELOW = 2 ** 70;
const NOT_REDUCIBLE: DoubleDouble = { hi: Number.NaN, lo: Number.NaN };
// The first pass leaves under 2^20 turns there, the second at most one, which the third takes off.
const MAX_PASSES = 3;

/** a less whole turns of 2π: a pair whose hi is in [−π, π], to about 2^−106·|a|, reduced again while a pass leaves a
 *  turn over; NaN from |a.hi| = 2^70 (about 1.2E21) up. */
export function ddReduceTwoPi(a: DoubleDouble): DoubleDouble {
  if (!(Math.abs(a.hi) < REDUCIBLE_BELOW)) return { ...NOT_REDUCIBLE };
  const state = { reduced: lessTurns(a), passes: 1 };
  while (Math.abs(state.reduced.hi) > Math.PI && state.passes < MAX_PASSES) {
    state.reduced = lessTurns(state.reduced);
    state.passes += 1;
  }
  return state.reduced;
}

/** cos(a) for a pair, from the double's cosine and the first-order correction for lo; |lo| must be small, as after ddReduceTwoPi. */
export const ddCos = (a: DoubleDouble): number => Math.cos(a.hi) - Math.sin(a.hi) * a.lo;

/** sin(a) for a pair, likewise. */
export const ddSin = (a: DoubleDouble): number => Math.sin(a.hi) + Math.cos(a.hi) * a.lo;

/** The double next to x in the direction's sign. */
export function nextAfter(x: number, direction: number): number {
  if (x === 0) return direction > 0 ? Number.MIN_VALUE : -Number.MIN_VALUE;
  const view = new DataView(new ArrayBuffer(Float64Array.BYTES_PER_ELEMENT));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  view.setBigUint64(0, x > 0 === direction > 0 ? bits + 1n : bits - 1n);
  return view.getFloat64(0);
}
