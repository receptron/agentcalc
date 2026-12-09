// Number pairs for the comparison operators' 15-digit rule (src/engine/fifteenDigitOrder.ts), and an
// independently written ordering: the exact decimal expansion of each double, from its bits with BigInt,
// rounded half away from 0 to 15 significant digits.

import { pick, type Random } from "./seededRandom.ts";

const SIGNIFICANT_DIGITS = 15;
const MANTISSA_BITS = 52n;
const EXPONENT_MASK = 0x7ffn;
const EXPONENT_BIAS = 1075;
const FLOAT64_BYTES = 8;
const LARGEST_EXPONENT = 308;
const SMALLEST_EXPONENT = -323;
const LARGEST_ULP_STEPS = 64;
const LARGEST_MULTIPLE = 5000;
const LARGEST_SHIFT = 293;
const SMALLEST_SHIFT = -335;
const TEN = 10n;
const HALF_UP = 5n;

interface Decimal {
  /** The digits as an integer, exactly 15 of them. */
  digits: bigint;
  /** The power of ten of the last digit. */
  exponent: number;
}

/** The exact value of a finite double above 0 as `integer * 10^exponent`. */
function exactDecimal(magnitude: number): { integer: bigint; exponent: number } {
  const view = new DataView(new ArrayBuffer(FLOAT64_BYTES));
  view.setFloat64(0, magnitude);
  const bits = view.getBigUint64(0);
  const biased = Number((bits >> MANTISSA_BITS) & EXPONENT_MASK);
  const fraction = bits & ((1n << MANTISSA_BITS) - 1n);
  const mantissa = biased === 0 ? fraction : fraction | (1n << MANTISSA_BITS);
  const binaryExponent = Math.max(biased, 1) - EXPONENT_BIAS;
  if (binaryExponent >= 0) return { integer: mantissa << BigInt(binaryExponent), exponent: 0 };
  return { integer: mantissa * HALF_UP ** BigInt(-binaryExponent), exponent: binaryExponent };
}

/** A finite double above 0 rounded half away from 0 to 15 significant digits. */
function roundedDecimal(magnitude: number): Decimal {
  const { integer, exponent } = exactDecimal(magnitude);
  const surplus = integer.toString().length - SIGNIFICANT_DIGITS;
  if (surplus <= 0) return { digits: integer * TEN ** BigInt(-surplus), exponent: exponent + surplus };
  const kept = integer / TEN ** BigInt(surplus);
  const firstDropped = (integer / TEN ** BigInt(surplus - 1)) % TEN;
  const rounded = firstDropped >= HALF_UP ? kept + 1n : kept;
  const carried = rounded.toString().length > SIGNIFICANT_DIGITS;
  return { digits: carried ? rounded / TEN : rounded, exponent: exponent + surplus + (carried ? 1 : 0) };
}

const orderOf = (left: bigint | number, right: bigint | number): number => {
  if (left === right) return 0;
  return left < right ? -1 : 1;
};

function compareRoundedMagnitudes(left: number, right: number): number {
  const [a, b] = [roundedDecimal(left), roundedDecimal(right)];
  return orderOf(a.exponent, b.exponent) || orderOf(a.digits, b.digits);
}

/** -1, 0 or 1 as finite `left` orders before, with or after finite `right` at 15 significant digits. */
export function independentFifteenDigitOrder(left: number, right: number): number {
  const signs = orderOf(Math.sign(left), Math.sign(right));
  if (signs !== 0 || left === 0) return signs;
  return left > 0 ? compareRoundedMagnitudes(left, right) : compareRoundedMagnitudes(-right, -left);
}

const FLIP_SIGN = 0.5;
const signed = (random: Random, value: number): number => (random() < FLIP_SIGN ? -value : value);

/** A double of any binade, subnormals included. */
function anyMagnitude(random: Random): number {
  const exponent = SMALLEST_EXPONENT + Math.floor(random() * (LARGEST_EXPONENT - SMALLEST_EXPONENT + 1));
  const value = (1 + random() * 9) * 10 ** exponent;
  return Number.isFinite(value) && value > 0 ? value : Number.MIN_VALUE;
}

/** `value` moved `steps` doubles away from 0 (finite while it stays below the largest double). */
export function stepped(value: number, steps: number): number {
  const view = new DataView(new ArrayBuffer(FLOAT64_BYTES));
  view.setFloat64(0, value);
  view.setBigUint64(0, view.getBigUint64(0) + BigInt(steps));
  const moved = view.getFloat64(0);
  return Number.isFinite(moved) ? moved : value;
}

type PairMaker = (random: Random) => [number, number];

/** A 15-digit decimal and that decimal with two more random digits: equal at 15 digits unless they round across. */
const sixteenthDigit: PairMaker = (random) => {
  const digits = String(1e14 + Math.floor(random() * 9e14));
  const tail = String(Math.floor(random() * 100)).padStart(2, "0");
  const exponent = SMALLEST_SHIFT + Math.floor(random() * (LARGEST_SHIFT - SMALLEST_SHIFT + 1));
  return [Number(`${digits}e${exponent}`), Number(`${digits}${tail}e${exponent - 2}`)];
};

const PAIR_MAKERS: readonly PairMaker[] = [
  (random) => {
    const value = signed(random, anyMagnitude(random));
    return [value, value];
  },
  (random) => {
    const value = anyMagnitude(random);
    return [signed(random, value), signed(random, stepped(value, 1 + Math.floor(random() * LARGEST_ULP_STEPS)))];
  },
  (random) => {
    const [left, right] = sixteenthDigit(random);
    return random() < FLIP_SIGN ? [left, right] : [-left, -right];
  },
  (random) => {
    const n = 1 + Math.floor(random() * LARGEST_MULTIPLE);
    return [n * 0.1, n / 10];
  },
  (random) => {
    const base = 10 ** (15 + Math.floor(random() * 3));
    return [signed(random, base + Math.floor(random() * 30)), signed(random, base + Math.floor(random() * 30))];
  },
  (random) => [signed(random, anyMagnitude(random) * 1e-290), pick(random, [0, Number.MIN_VALUE, -Number.MIN_VALUE, 1e-300])],
  (random) => [signed(random, anyMagnitude(random)), signed(random, anyMagnitude(random))],
  (random) => [Math.floor(random() * 2e6) - 1e6, Math.floor(random() * 2e6) - 1e6],
];

/** A number pair from one of the shapes the 15-digit rule cares about. */
export const generatedPair = (random: Random): [number, number] => pick(random, PAIR_MAKERS)(random);
