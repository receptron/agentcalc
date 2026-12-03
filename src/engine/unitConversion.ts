/**
 * CONVERT's rule: find each unit by its name, exactly or as a prefix and a unit that takes one, and
 * convert within one group. Pure.
 */

import { NA_ERROR, type SpreadsheetError } from "./spreadsheet-errors";
import { UNITS, type Unit } from "./unitTable";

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

function prefixedUnit(name: string): NamedUnit | undefined {
  const readings = [...BINARY_PREFIXES, ...DECIMAL_PREFIXES].map((prefix) =>
    name.startsWith(prefix.text) ? afterPrefix(name.slice(prefix.text.length), prefix) : undefined,
  );
  return readings.find((found) => found !== undefined);
}

/** The unit a name stands for, with case, or undefined. */
export function namedUnit(name: string): NamedUnit | undefined {
  const unit = UNIT_BY_NAME.get(name);
  return unit === undefined ? prefixedUnit(name) : { unit, scale: 1 };
}

const KELVIN_AT_ZERO_CELSIUS = 273.15;
const RANKINE_AT_ZERO_CELSIUS = 491.67;
const FAHRENHEIT_AT_ZERO_CELSIUS = 32;
const FAHRENHEIT_PER_CELSIUS = 1.8;
const REAUMUR_PER_CELSIUS = 0.8;

interface TemperatureScale {
  readonly toCelsius: (value: number) => number;
  readonly fromCelsius: (celsius: number) => number;
}

const TEMPERATURE_SCALES: ReadonlyMap<string, TemperatureScale> = new Map([
  ["C", { toCelsius: (value: number) => value, fromCelsius: (celsius: number) => celsius }],
  [
    "F",
    {
      toCelsius: (value: number) => (value - FAHRENHEIT_AT_ZERO_CELSIUS) / FAHRENHEIT_PER_CELSIUS,
      fromCelsius: (celsius: number) => celsius * FAHRENHEIT_PER_CELSIUS + FAHRENHEIT_AT_ZERO_CELSIUS,
    },
  ],
  ["K", { toCelsius: (value: number) => value - KELVIN_AT_ZERO_CELSIUS, fromCelsius: (celsius: number) => celsius + KELVIN_AT_ZERO_CELSIUS }],
  [
    "Rank",
    {
      toCelsius: (value: number) => (value - RANKINE_AT_ZERO_CELSIUS) / FAHRENHEIT_PER_CELSIUS,
      fromCelsius: (celsius: number) => celsius * FAHRENHEIT_PER_CELSIUS + RANKINE_AT_ZERO_CELSIUS,
    },
  ],
  ["Reau", { toCelsius: (value: number) => value / REAUMUR_PER_CELSIUS, fromCelsius: (celsius: number) => celsius * REAUMUR_PER_CELSIUS }],
]);

const scaleOf = (unit: Unit): TemperatureScale | undefined => TEMPERATURE_SCALES.get(unit.names[0] ?? "");

function convertTemperature(value: number, from: NamedUnit, to: NamedUnit): number | SpreadsheetError {
  const fromScale = scaleOf(from.unit);
  const toScale = scaleOf(to.unit);
  if (fromScale === undefined || toScale === undefined) return NA_ERROR;
  return toScale.fromCelsius(fromScale.toCelsius(value * from.scale)) / to.scale;
}

/** `value` in `fromName` written in `toName`; #N/A when a name is unknown or the groups differ. */
export function convertUnits(value: number, fromName: string, toName: string): number | SpreadsheetError {
  const from = namedUnit(fromName);
  const to = namedUnit(toName);
  if (from === undefined || to === undefined || from.unit.group !== to.unit.group) return NA_ERROR;
  if (from.unit.group === "temperature") return convertTemperature(value, from, to);
  return (value * from.scale * from.unit.size) / (to.scale * to.unit.size);
}
