/**
 * ANOVA.RM's rule: the repeated-measures analysis of variance of a balanced within-subject design, as
 * statsmodels' AnovaRM answers it. Each within effect is tested against its interaction with the subject.
 * A term's sum of squares is the sum over the observations of its squared effect, the inclusion-exclusion
 * of the marginal means over the term's factors; its degrees of freedom the product of (levels − 1). Pure.
 */

import { DIV_ZERO_ERROR, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fUpper } from "./distribution-families-math";
import type { Label } from "./metric-pairs-math";
import { labelCodes } from "./long-data-math";

/** A design in long format: each observation's value, subject and level of each within factor. */
export interface RepeatedDesign {
  values: number[];
  subjects: Label[];
  within: Label[][];
}

/** The factors coded: subject first, then each within factor; an observation's code per factor. */
interface Coded {
  codes: number[][];
  counts: number[];
}

const HEADER: CellValue[] = ["", "F Value", "Num DF", "Den DF", "Pr > F"];
const MIN_LEVELS = 2;
const SUBJECT = 1;

const membersOf = (mask: number, factors: number): number[] => Array.from({ length: factors }, (_, f) => f).filter((f) => (mask >> f) & 1);

/** The sub-masks of `mask`, itself and the empty one included. */
const subsetsOf = (mask: number): number[] => Array.from({ length: mask + 1 }, (_, sub) => sub).filter((sub) => (sub & mask) === sub);

const bitCount = (mask: number): number => mask.toString(2).replaceAll("0", "").length;

/** Each observation exactly once in every cell of subject × levels: the count of observations is the
 *  product of the level counts and no two share a cell. */
function isBalanced({ codes, counts }: Coded, size: number): boolean {
  const cells = counts.reduce((product, count) => product * count, 1);
  const keys = new Set(Array.from({ length: size }, (_, row) => codes.map((list) => list[row] ?? 0).join(",")));
  return cells === size && keys.size === size;
}

/** The mean of the values over each cell of the factors in `mask`, at every observation. */
function marginalMeans(values: readonly number[], coded: Coded, mask: number): number[] {
  const members = membersOf(mask, coded.counts.length);
  const keyAt = (row: number): string => members.map((f) => coded.codes[f]?.[row] ?? 0).join(",");
  const sums = values.reduce((tally, value, row) => {
    const [sum, count] = tally.get(keyAt(row)) ?? [0, 0];
    return tally.set(keyAt(row), [sum + value, count + 1]);
  }, new Map<string, [number, number]>());
  return values.map((_, row) => {
    const [sum, count] = sums.get(keyAt(row)) ?? [0, 1];
    return sum / count;
  });
}

/** A term's sum of squares: Σ over observations of Σ_{U ⊆ term} (−1)^{|term|−|U|} mean_U. */
function termSquares(values: readonly number[], coded: Coded, mask: number): number {
  const signed = subsetsOf(mask).map((sub) => ({ sign: (bitCount(mask) - bitCount(sub)) % 2 === 0 ? 1 : -1, means: marginalMeans(values, coded, sub) }));
  return values.reduce((sum, _, row) => sum + signed.reduce((effect, { sign, means }) => effect + sign * (means[row] ?? 0), 0) ** 2, 0);
}

const termDegrees = (coded: Coded, mask: number): number =>
  membersOf(mask, coded.counts.length).reduce((product, f) => product * ((coded.counts[f] ?? 1) - 1), 1);

/** One effect's row: F against the error term, its degrees of freedom and right tail; #DIV/0! for an error
 *  mean square of 0, #NUM! for sums that overflowed. */
function effectRow(name: string, values: readonly number[], coded: Coded, mask: number): CellValue[] {
  const error = mask | SUBJECT;
  const [numerator, denominator] = [termDegrees(coded, mask), termDegrees(coded, error)];
  const errorMean = termSquares(values, coded, error) / denominator;
  if (errorMean === 0) return [name, DIV_ZERO_ERROR, numerator, denominator, DIV_ZERO_ERROR];
  const f = termSquares(values, coded, mask) / numerator / errorMean;
  if (!Number.isFinite(f)) return [name, NUM_ERROR, numerator, denominator, NUM_ERROR];
  return [name, f, numerator, denominator, fUpper(f, numerator, denominator)];
}

/** The within terms in statsmodels' order (each factor, then their interaction), as masks over
 *  subject-first factors, with their names. */
function withinTerms(names: readonly string[]): [string, number][] {
  const single = names.map((name, index): [string, number] => [name, 1 << (index + 1)]);
  return names.length < MIN_LEVELS ? single : [...single, [names.join(":"), single.reduce((mask, [, bit]) => mask | bit, 0)]];
}

/** ANOVA.RM: a header row, then each within effect's F Value, Num DF, Den DF and Pr > F. A subject
 *  missing a cell or observed twice in one: #N/A, as AnovaRM refuses it; a single subject or a factor
 *  of a single level leaves no degrees of freedom: #DIV/0!. */
export function repeatedMeasuresTable(design: RepeatedDesign, names: readonly string[]): CellValue[][] | SpreadsheetError {
  const lists = [design.subjects, ...design.within].map(labelCodes);
  const coded: Coded = { codes: lists.map(({ codes }) => codes), counts: lists.map(({ count }) => count) };
  if (!isBalanced(coded, design.values.length)) return NA_ERROR;
  if (coded.counts.some((count) => count < MIN_LEVELS)) return DIV_ZERO_ERROR;
  return [HEADER, ...withinTerms(names).map(([name, mask]) => effectRow(name, design.values, coded, mask))];
}
