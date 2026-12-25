/**
 * Whether a binomial identity fit is the saturated one exactly, over the user's own numbers: the one test that lets
 * GLM accept a fit its rounded interior check could not, since a fit that matches every group's share attains the
 * largest likelihood any fit can.
 */

import { UNIT_EXPONENT, unitsOf } from "./exactRational";

/** The successes, trials and design (each column with the power of two it was divided by) of a binomial fit. */
export interface SaturationData {
  successes: readonly number[];
  trials: readonly number[];
  columns: readonly (readonly number[])[];
  exponents: readonly number[];
}

/** The rows of each distinct row of the user's design. */
function groupsOf(columns: readonly (readonly number[])[], rows: number): number[][] {
  const groups = new Map<string, number[]>();
  Array.from({ length: rows }, (_, row) => row).forEach((row) => {
    const key = JSON.stringify(columns.map((column) => column[row] ?? 0));
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [row]);
    else group.push(row);
  });
  return [...groups.values()];
}

const unitsTotal = (values: readonly number[], rows: readonly number[]): bigint => rows.reduce((total, row) => total + unitsOf(values[row] ?? 0), 0n);

/** x·beta at `row` times 2^(2·1074 + top), exactly: beta is in the scaled columns' units, x in the user's. */
function predictorUnits({ columns, exponents }: SaturationData, beta: readonly number[], row: number, top: number): bigint {
  return columns.reduce((total, column, j) => total + ((unitsOf(column[row] ?? 0) * unitsOf(beta[j] ?? 0)) << BigInt(top - (exponents[j] ?? 0))), 0n);
}

const allFinite = (values: readonly number[]): boolean => values.every(Number.isFinite);

/** Whether every number is finite, each row's successes within its positive trials, with one coefficient per column. */
const wellFormed = ({ successes, trials, columns }: SaturationData, beta: readonly number[]): boolean =>
  trials.length === successes.length &&
  beta.length === columns.length &&
  [successes, trials, beta, ...columns].every(allFinite) &&
  successes.every((count, row) => count >= 0 && count <= (trials[row] ?? 0) && (trials[row] ?? 0) > 0);

/** Whether beta gives every group of rows sharing a design row its share exactly, strictly between none and all of
 *  its trials. */
export function saturatedExactly(data: SaturationData, beta: readonly number[]): boolean {
  if (!wellFormed(data, beta)) return false;
  const top = Math.max(0, ...data.exponents);
  const shift = BigInt(2 * UNIT_EXPONENT + top);
  return groupsOf(data.columns, data.successes.length).every((rows) => {
    const [successes, trials] = [unitsTotal(data.successes, rows), unitsTotal(data.trials, rows)];
    const first = rows[0] ?? 0;
    return successes > 0n && successes < trials && successes << shift === trials * predictorUnits(data, beta, first, top);
  });
}

/** beta, or else beta with only its constant kept, whichever is exactly the saturated fit; null when neither is: a
 *  fit whose groups all share one share can settle a slope rounding away from 0. */
export function saturatedCandidate(data: SaturationData, beta: readonly number[], withConstant: boolean): number[] | null {
  const constantOnly = beta.map((coefficient, j) => (j === 0 ? coefficient : 0));
  const candidates = withConstant ? [[...beta], constantOnly] : [[...beta]];
  return candidates.find((candidate) => saturatedExactly(data, candidate)) ?? null;
}
