/**
 * A sample's standard deviation carried as a mantissa times a power of two, so a spread past the largest double, or
 * one whose squares fall among the subnormals, still reaches an answer it brings back into range. Pure.
 */

import { scaleExponent } from "./equilibration";
import type { ScaledNumber } from "./scaledNumber";
import { sampleSquaredDeviations, sampleStdev } from "./statistical-math";
import { atUnitScale, squaresFallAmongSubnormals } from "./unit-scale-math";
import { worksheetSampleStdev } from "./worksheet-spread-math";
import type { SpreadsheetError } from "../spreadsheet-errors";

/** The sample standard deviation at exponent 0 while it is finite and its squared deviations stay above the
 *  subnormals; else that of the values shifted to unit scale, which shifts the spread by the same power only. */
export function scaledSampleStdev(values: readonly number[]): ScaledNumber | SpreadsheetError {
  const spread = sampleStdev([...values]);
  if (typeof spread !== "number") return spread;
  const overflows = !Number.isFinite(spread) && values.every(Number.isFinite);
  if (!overflows && !squaresFallAmongSubnormals(values, sampleSquaredDeviations(values))) return { mantissa: spread, exponent: 0 };
  const exponent = scaleExponent(values);
  const reduced = worksheetSampleStdev(atUnitScale(values, exponent));
  return typeof reduced === "number" ? { mantissa: reduced, exponent } : reduced;
}
