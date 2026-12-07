/**
 * CONVERT's rule: read each name exactly or as a prefix and a unit that takes one, keep the first
 * readings that share a group, and convert within it. Pure.
 */

import { NA_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { UNITS, type Unit } from "./unitTable";
import { directTemperature } from "./directTemperature";

/** A unit as named: the unit, and the multiplier its prefix adds (already squared or cubed). */
export interface NamedUnit {
  readonly unit: Unit;
  readonly scale: number;
}

const DECIMAL_BASE = 10;
const BINARY_BASE = 2;
const BINARY_STEP = 10;

interface Prefix {
  readonly text: string;
  readonly base: number;
  readonly exponent: number;
}

const decimal = (text: string, exponent: number): Prefix => ({ text, base: DECIMAL_BASE, exponent });

/** "da" before "d", so that deka is read before deci. */
const DECIMAL_PREFIXES: readonly Prefix[] = [
  decimal("da", 1),
  decimal("Y", 24),
  decimal("Z", 21),
  decimal("E", 18),
  decimal("P", 15),
  decimal("T", 12),
  decimal("G", 9),
  decimal("M", 6),
  decimal("k", 3),
  decimal("h", 2),
  decimal("e", 1),
  decimal("d", -1),
  decimal("c", -2),
  decimal("m", -3),
  decimal("u", -6),
  decimal("n", -9),
  decimal("p", -12),
  decimal("f", -15),
  decimal("a", -18),
  decimal("z", -21),
  decimal("y", -24),
];

const BINARY_PREFIXES: readonly Prefix[] = ["ki", "Mi", "Gi", "Ti", "Pi", "Ei", "Zi", "Yi"].map((text, index) => ({
  text,
  base: BINARY_BASE,
  exponent: BINARY_STEP * (index + 1),
}));

const UNIT_BY_NAME: ReadonlyMap<string, Unit> = new Map(UNITS.flatMap((unit) => unit.names.map((name): [string, Unit] => [name, unit])));

/** The unit `rest` names when written after `prefix`, or undefined. */
function afterPrefix(rest: string, prefix: Prefix): NamedUnit | undefined {
  const unit = UNIT_BY_NAME.get(rest);
  if (unit === undefined || !unit.prefixed) return undefined;
  if (prefix.base === BINARY_BASE && unit.group !== "information") return undefined;
  return { unit, scale: prefix.base ** (prefix.exponent * unit.power) };
}

function prefixedReadings(name: string): NamedUnit[] {
  return [...BINARY_PREFIXES, ...DECIMAL_PREFIXES].flatMap((prefix) => {
    const reading = name.startsWith(prefix.text) ? afterPrefix(name.slice(prefix.text.length), prefix) : undefined;
    return reading === undefined ? [] : [reading];
  });
}

/** Every unit a name can stand for, with case: the whole name first, then each prefix and unit. */
export function unitReadings(name: string): NamedUnit[] {
  const unit = UNIT_BY_NAME.get(name);
  return [...(unit === undefined ? [] : [{ unit, scale: 1 }]), ...prefixedReadings(name)];
}

/** The unit a name stands for on its own: its first reading, or undefined. */
export function namedUnit(name: string): NamedUnit | undefined {
  return unitReadings(name)[0];
}

const KELVIN_AT_ZERO_CELSIUS = 273.15;
const RANKINE_AT_ZERO_CELSIUS = 491.67;
const FAHRENHEIT_AT_ZERO_CELSIUS = 32;
const FAHRENHEIT_PER_CELSIUS = 1.8;
const REAUMUR_PER_CELSIUS = 0.8;

interface TemperatureScale {
  readonly toCelsius: (value: number) => number;
  readonly fromCelsius: (celsius: number) => number;
  /** Excel drops kelvin's prefix when converting to or from Rankine or Réaumur. */
  readonly honoursKelvinPrefix: boolean;
}

const TEMPERATURE_SCALES: ReadonlyMap<string, TemperatureScale> = new Map([
  ["C", { toCelsius: (value: number) => value, fromCelsius: (celsius: number) => celsius, honoursKelvinPrefix: true }],
  [
    "F",
    {
      toCelsius: (value: number) => (value - FAHRENHEIT_AT_ZERO_CELSIUS) / FAHRENHEIT_PER_CELSIUS,
      fromCelsius: (celsius: number) => celsius * FAHRENHEIT_PER_CELSIUS + FAHRENHEIT_AT_ZERO_CELSIUS,
      honoursKelvinPrefix: true,
    },
  ],
  [
    "K",
    {
      toCelsius: (value: number) => value - KELVIN_AT_ZERO_CELSIUS,
      fromCelsius: (celsius: number) => celsius + KELVIN_AT_ZERO_CELSIUS,
      honoursKelvinPrefix: true,
    },
  ],
  [
    "Rank",
    {
      toCelsius: (value: number) => (value - RANKINE_AT_ZERO_CELSIUS) / FAHRENHEIT_PER_CELSIUS,
      fromCelsius: (celsius: number) => celsius * FAHRENHEIT_PER_CELSIUS + RANKINE_AT_ZERO_CELSIUS,
      honoursKelvinPrefix: false,
    },
  ],
  [
    "Reau",
    {
      toCelsius: (value: number) => value / REAUMUR_PER_CELSIUS,
      fromCelsius: (celsius: number) => celsius * REAUMUR_PER_CELSIUS,
      honoursKelvinPrefix: false,
    },
  ],
]);

const scaleOf = (unit: Unit): TemperatureScale | undefined => TEMPERATURE_SCALES.get(unit.names[0] ?? "");

function convertTemperature(value: number, from: NamedUnit, to: NamedUnit): number | SpreadsheetError {
  const fromScale = scaleOf(from.unit);
  const toScale = scaleOf(to.unit);
  if (fromScale === undefined || toScale === undefined) return NA_ERROR;
  const prefixed = fromScale.honoursKelvinPrefix && toScale.honoursKelvinPrefix;
  const [fromPrefix, toPrefix] = prefixed ? [from.scale, to.scale] : [1, 1];
  const direct = directTemperature(value, { scale: from.unit.names[0] ?? "", prefix: fromPrefix }, { scale: to.unit.names[0] ?? "", prefix: toPrefix });
  return direct ?? toScale.fromCelsius(fromScale.toCelsius(value * fromPrefix)) / toPrefix;
}

/** The first reading of `fromName`, then of `toName`, that share a group; undefined when none do. */
function agreeingReadings(fromName: string, toName: string): [NamedUnit, NamedUnit] | undefined {
  const toReadings = unitReadings(toName);
  const pairs = unitReadings(fromName).flatMap((from) => toReadings.map((to): [NamedUnit, NamedUnit] => [from, to]));
  return pairs.find(([from, to]) => from.unit.group === to.unit.group);
}

/** `value` in `fromName` written in `toName`; #N/A when a name is unknown or no readings share a group. */
export function convertUnits(value: number, fromName: string, toName: string): number | SpreadsheetError {
  const readings = agreeingReadings(fromName, toName);
  if (readings === undefined) return NA_ERROR;
  const [from, to] = readings;
  if (from.unit.group === "temperature") return convertTemperature(value, from, to);
  return (value * from.scale * from.unit.size) / (to.scale * to.unit.size);
}
