/**
 * Data standardised by numpy's mean and std, also where the plain std of finite data is no double (its sum or squares
 * overflow): then it is taken on the data scaled by the power of two of their largest magnitude. Pure.
 */

import { numpyMean, numpyStd } from "./numpy-sum";
import { timesPowerOfTwo } from "./scaledNumber";

/** Data as (x − centre) / spread, with the centre and spread they were standardised by. */
export interface Standardised {
  readonly values: number[];
  readonly centre: number;
  readonly spread: number;
}

/** The data by numpy's std, about their mean or a given centre; null where the spread is 0 or not a number. */
export function sampleStandardised(values: readonly number[], about: number | null = null): Standardised | null {
  const plainSpread = numpyStd(values);
  if (Number.isFinite(plainSpread) || !values.every(Number.isFinite)) return byPlainSpread(values, about, plainSpread);
  const power = Math.floor(Math.log2(values.reduce((most, x) => Math.max(most, Math.abs(x)), 0)));
  const scaled = values.map((x) => timesPowerOfTwo(x, -power));
  const scaledCentre = about === null ? numpyMean(scaled) : timesPowerOfTwo(about, -power);
  const scaledSpread = numpyStd(scaled);
  if (!(scaledSpread > 0)) return null;
  const [centre, spread] = [timesPowerOfTwo(scaledCentre, power), timesPowerOfTwo(scaledSpread, power)];
  return { values: scaled.map((y) => (y - scaledCentre) / scaledSpread), centre, spread };
}

function byPlainSpread(values: readonly number[], about: number | null, spread: number): Standardised | null {
  const centre = about ?? numpyMean(values);
  return spread > 0 ? { values: values.map((x) => (x - centre) / spread), centre, spread } : null;
}
