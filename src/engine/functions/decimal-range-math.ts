/**
 * The number of whole steps in a range of doubles, counted on the decimals they stand for: each end is read
 * as its shortest round-trip decimal (what JavaScript prints, and what was typed for 0.14 or −9.7), and the
 * steps are counted in exact decimal arithmetic. Pure.
 */

/** A decimal as an integer and the power of ten it is divided by: 1.25 is { units: 125n, places: 2 }. */
interface Decimal {
  units: bigint;
  places: number;
}

const SHORTEST_DECIMAL = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]\d+))?$/;
const TEN = 10n;

/** The shortest decimal that reads back as `value` (a finite double). */
export function shortestDecimal(value: number): Decimal {
  const [, sign = "", whole = "0", fraction = "", exponent = "0"] = SHORTEST_DECIMAL.exec(String(value)) ?? [];
  const places = fraction.length - Number(exponent);
  const digits = BigInt(`${sign}${whole}${fraction}`);
  return places >= 0 ? { units: digits, places } : { units: digits * TEN ** BigInt(-places), places: 0 };
}

const atPlaces = (decimal: Decimal, places: number): bigint => decimal.units * TEN ** BigInt(places - decimal.places);

/** How many of start, start + 1, … are at most end, the two read as their shortest decimals; 0 when start > end. */
export function termCount(start: number, end: number): number {
  if (start > end) return 0;
  const [from, to] = [shortestDecimal(start), shortestDecimal(end)];
  const places = Math.max(from.places, to.places);
  return Number((atPlaces(to, places) - atPlaces(from, places)) / TEN ** BigInt(places)) + 1;
}

/** The indices start, start + 1, … as the decimals they stand for (0.14, 1.14, … rather than 0.14 + 1 =
 *  1.1400000000000001), each the double nearest its decimal; whole starts step by plain addition. */
export function rangeIndex(start: number): (step: number) => number {
  if (Number.isInteger(start)) return (step) => start + step;
  const { units, places } = shortestDecimal(start);
  const unit = TEN ** BigInt(places);
  return (step) => Number(`${String(units + BigInt(step) * unit)}e-${String(places)}`);
}

const MANTISSA_BITS = 52;
const TWO = 2n;

/** value as an exact fraction numerator / 2^shift (value a finite double of size at least 1). */
function binaryFraction(value: number): { numerator: bigint; shift: number } {
  const guess = Math.max(0, MANTISSA_BITS - Math.floor(Math.log2(Math.abs(value))));
  // log2 may round up just below a power of 2, leaving one binary place uncounted.
  const shift = Number.isInteger(value * 2 ** guess) ? guess : guess + 1;
  return { numerator: BigInt(value * 2 ** shift), shift };
}

/** Whether the double nearest a decimal differs from it by 2^−bits or more (bits at most 52, so never below 1). */
function roundsBy(decimal: Decimal, bits: number): boolean {
  const value = Number(`${String(decimal.units)}e-${String(decimal.places)}`);
  if (Math.abs(value) < 1) return false;
  const { numerator, shift } = binaryFraction(value);
  const tens = TEN ** BigInt(decimal.places);
  const difference = decimal.units * TWO ** BigInt(shift) - numerator * tens;
  const size = difference < 0n ? -difference : difference;
  return size * TWO ** BigInt(bits) >= tens * TWO ** BigInt(shift);
}

/** Whether start + steps, as a decimal, or start itself is a double 2^−bits or more from its decimal. The indices
 *  between need no check: each is nearer 0 than one of the two, where the doubles' grid is finer and contains
 *  the coarser one, so its rounding is no larger. */
export function indexRoundsOff(start: number, steps: number, bits: number): boolean {
  const first = shortestDecimal(start);
  const last = { units: first.units + BigInt(steps) * TEN ** BigInt(first.places), places: first.places };
  return roundsBy(first, bits) || roundsBy(last, bits);
}
