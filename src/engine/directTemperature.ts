/**
 * Temperature pairs CONVERT answers without passing through Celsius, as Excel does: through Celsius
 * an offset added and taken away again leaves a rounding error (`CONVERT(1,"kK","Rank")` would be
 * 1.8000000000000682; Excel records 1.8). Pure.
 */

const RANKINE_PER_KELVIN = 1.8;
const RANKINE_AT_ZERO_FAHRENHEIT = 459.67;

/** A temperature as written: its scale ("C", "F", "K", "Rank", "Reau") and the prefix multiplier applied to it. */
export interface WrittenScale {
  readonly scale: string;
  readonly prefix: number;
}

type Direct = (value: number) => number;

/** Pairs that share a zero (K and Rank) or a degree size (F and Rank), keyed "from>to". */
const DIRECT_PAIRS: ReadonlyMap<string, Direct> = new Map([
  ["K>Rank", (value: number) => value * RANKINE_PER_KELVIN],
  ["Rank>K", (value: number) => value / RANKINE_PER_KELVIN],
  ["F>Rank", (value: number) => value + RANKINE_AT_ZERO_FAHRENHEIT],
  ["Rank>F", (value: number) => value - RANKINE_AT_ZERO_FAHRENHEIT],
]);

/** `value` written in `from`, in `to`, when the pair converts directly; undefined when it goes through Celsius.
 *  A scale to itself keeps the value, rescaled by the prefixes. K and Rank, F and Rank take a factor or an offset only;
 *  Rankine drops kelvin's prefix, so these read none. */
export function directTemperature(value: number, from: WrittenScale, to: WrittenScale): number | undefined {
  if (from.scale === to.scale) return (value * from.prefix) / to.prefix;
  const direct = DIRECT_PAIRS.get(`${from.scale}>${to.scale}`);
  return direct === undefined ? undefined : direct(value);
}
