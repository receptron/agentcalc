/**
 * A fixed duration as pandas' `to_offset` reads one for `rolling("7D")`, step by step, so the same texts
 * are durations here and there: components `[sign][number][spaces]unit`, apart only by spaces; a fraction
 * moved to the next finer unit until it is whole (`"1.5h"` is 90 minutes, `".5ns"` is none); units of
 * different sizes added as Timedeltas, which hold a signed 64-bit count of nanoseconds. Pure.
 */

/** pandas' fixed units from the coarsest, and how many of the next finer one each holds. */
const UNITS = ["D", "h", "min", "s", "ms", "us", "ns"];
const FINER_PER_UNIT = [24, 60, 60, 1000, 1000, 1000];
const UNIT_NANOSECONDS = [86_400_000_000_000n, 3_600_000_000_000n, 60_000_000_000n, 1_000_000_000n, 1_000_000n, 1000n, 1n];
/** pandas reads `min`, `us` and `ns` in any case, `d` as `D`, and the others (`h`, `s`, `ms`) only as written. */
const ANY_CASE_UNITS = new Set(["min", "us", "ns"]);
const COMPONENT = /([+-]?\d*|[+-]?\d*\.\d*)\s*([A-Za-z]+(?:-[\dA-Za-z-]+)?)/g;
const INT64_LARGEST = 2n ** 63n - 1n;
/** numpy's `isclose(n % 1, 0)`: how near a whole count must be to be taken as one. */
const WHOLE_TOLERANCE = 1e-8;

interface Tick {
  unit: number;
  count: bigint;
}

const unitIndex = (name: string): number => {
  const lower = name.toLowerCase();
  if (ANY_CASE_UNITS.has(lower)) return UNITS.indexOf(lower);
  return UNITS.indexOf(name === "d" ? "D" : name);
};

const fitsInt64 = (value: bigint): boolean => value <= INT64_LARGEST && value >= -INT64_LARGEST - 1n;

/** A tick holds its count in a C long, so pandas raises on a count past one. */
const tickOf = (unit: number, count: bigint): Tick | null => (fitsInt64(count) ? { unit, count } : null);

/** `factor` of `count` of a unit: whole there, or moved to the next finer unit; null past nanoseconds. */
function tickTimes(unit: number, count: number, factor: number): Tick | null {
  const product = factor * count;
  const rawRemainder = product % 1;
  const remainder = rawRemainder < 0 ? rawRemainder + 1 : rawRemainder;
  if (Math.abs(remainder) <= WHOLE_TOLERANCE) return tickOf(unit, BigInt(Math.trunc(product)));
  const finer = FINER_PER_UNIT[unit];
  return finer === undefined ? null : tickTimes(unit + 1, count * finer, factor);
}

const nanosecondsOf = (tick: Tick): bigint => tick.count * (UNIT_NANOSECONDS[tick.unit] ?? 0n);

/** A count of nanoseconds as pandas' `delta_to_tick` names it: in the coarsest unit that holds it whole. */
function tickOfNanoseconds(nanoseconds: bigint): Tick {
  const unit = UNIT_NANOSECONDS.findIndex((size, index) => index > 0 && nanoseconds % size === 0n);
  return { unit, count: nanoseconds / (UNIT_NANOSECONDS[unit] ?? 1n) };
}

/** Two ticks added as pandas adds them: counts of one unit as they are, else as Timedeltas that must fit. */
function addTicks(left: Tick, right: Tick): Tick | null {
  if (left.unit === right.unit) return tickOf(left.unit, left.count + right.count);
  const [leftNs, rightNs] = [nanosecondsOf(left), nanosecondsOf(right)];
  const sum = leftNs + rightNs;
  return fitsInt64(leftNs) && fitsInt64(rightNs) && fitsInt64(sum) ? tickOfNanoseconds(sum) : null;
}

/** One component's tick: its number (1 when left out) times its unit, the first component's sign after it. */
function componentTick(stride: string, name: string, firstSign: bigint | null): Tick | null {
  const unit = unitIndex(name);
  const factor = stride === "" ? 1 : Number(stride);
  if (unit === -1 || !/\d/.test(stride === "" ? "1" : stride)) return null;
  const tick = tickTimes(unit, 1, factor);
  return tick && firstSign !== null ? tickOf(tick.unit, tick.count * firstSign) : tick;
}

const isBlank = (text: string): boolean => text.trim() === "";

/** The components of `text` with the text between them, or null when anything but spaces lies between. */
function components(text: string): RegExpExecArray[] | null {
  const found = [...text.matchAll(COMPONENT)];
  const ends = [0, ...found.map((match) => match.index + match[0].length)];
  const between = found.map((match, index) => text.slice(ends[index], match.index));
  const rest = text.slice(ends[ends.length - 1]);
  return found.length > 0 && between.every(isBlank) && isBlank(rest) ? found : null;
}

/** The duration pandas reads `text` as, in nanoseconds, or null where pandas raises or reads no fixed duration. */
export function pandasDurationNanoseconds(text: string): bigint | null {
  const found = components(text);
  if (found === null) return null;
  const firstSign = (found[0]?.[1] ?? "").startsWith("-") ? -1n : 1n;
  const total = found.reduce<Tick | null>((sum, [, stride = "", name = ""], index) => {
    if (index > 0 && sum === null) return null;
    const tick = componentTick(stride, name, index === 0 ? null : firstSign);
    return tick === null || sum === null ? tick : addTicks(sum, tick);
  }, null);
  if (total === null) return null;
  const nanoseconds = nanosecondsOf(total);
  return fitsInt64(nanoseconds) ? nanoseconds : null;
}
