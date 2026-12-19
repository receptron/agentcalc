/**
 * A sample's standard deviation carried as a mantissa times a power of two, so a spread past the largest double still
 * reaches an answer it brings back into range. Pure.
 */

import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo, type ScaledNumber } from "./scaledNumber";
import { plainDeviationOver } from "./scaledSpread";
import { sampleStdev } from "./statistical-math";
import type { SpreadsheetError } from "../spreadsheet-errors";

const SMALLEST_NORMAL = 2 ** -1022;

/** STDEV.S for the risk ratios and fits, except a spread below the smallest normal double: it has lost digits those
 *  products and quotients would magnify, so it is taken by the plain arithmetic, as before the spread kept its range. */
export function riskSampleStdev(values: readonly number[]): number | SpreadsheetError {
  const spread = sampleStdev([...values]);
  return typeof spread === "number" && spread > 0 && spread < SMALLEST_NORMAL ? plainDeviationOver(values, values.length - 1) : spread;
}

/** The sample standard deviation at exponent 0, unless it overflows over finite values: then that of the values
 *  shifted down by their largest power of two, which shifts the spread by the same power and nothing else. */
export function scaledSampleStdev(values: readonly number[]): ScaledNumber | SpreadsheetError {
  const spread = riskSampleStdev(values);
  if (typeof spread !== "number") return spread;
  if (Number.isFinite(spread) || !values.every(Number.isFinite)) return { mantissa: spread, exponent: 0 };
  const exponent = scaleExponent(values);
  const reduced = sampleStdev(values.map((value) => timesPowerOfTwo(value, -exponent)));
  return typeof reduced === "number" ? { mantissa: reduced, exponent } : reduced;
}
