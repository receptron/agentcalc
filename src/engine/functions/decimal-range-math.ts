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
