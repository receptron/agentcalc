/**
 * How POLYDIV, POLYGCD, POLYFACTOR and APART read coefficients and lay out exact answers: a coefficient is
 * read as RATIONAL reads a number (the nearest fraction with a denominator up to a million), and an exact
 * answer is written back as a number only while its numerator and denominator are exact doubles (2^53),
 * else #NUM!. Pure.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import type { IntegerFactor } from "./integer-polynomial-factor-math";
import type { PartialFraction } from "./partial-fraction-math";
import { exactFraction, limitDenominator, type Fraction } from "./rational-math";
import { trim } from "./rational-polynomial-math";

const READ_MAX_DENOMINATOR = 1_000_000n;
const LARGEST_EXACT = 2n ** 53n;
const BLANK = "";

/** The coefficients as exact fractions, trailing zeros dropped (the zero polynomial is empty). */
export const exactCoefficients = (values: readonly number[]): Fraction[] => trim(values.map((x) => limitDenominator(exactFraction(x), READ_MAX_DENOMINATOR)));

const isExact = (n: bigint): boolean => (n < 0n ? -n : n) <= LARGEST_EXACT;

/** q as a number, or #NUM! past 2^53 in numerator or denominator. */
export const fractionCell = (q: Fraction): number | SpreadsheetError =>
  isExact(q.numerator) && isExact(q.denominator) ? Number(q.numerator) / Number(q.denominator) : NUM_ERROR;

/** The polynomial's cells; the zero polynomial is a single 0. */
export const polynomialCells = (p: readonly Fraction[]): (number | SpreadsheetError)[] => (p.length === 0 ? [0] : p.map(fractionCell));

/** The first error in a grid of cells, if any. */
export const firstError = (cells: readonly CellValue[]): SpreadsheetError | undefined => cells.find(isSpreadsheetErrorValue);

const padded = (cells: readonly CellValue[], width: number): CellValue[] => [...cells, ...Array.from({ length: width - cells.length }, () => BLANK)];

const widest = (lines: readonly (readonly CellValue[])[]): number => Math.max(...lines.map((line) => line.length));

/** POLYDIV's two lines, quotient then remainder, the shorter padded with 0. */
export function quotientAndRemainderLines(quotient: readonly Fraction[], remainder: readonly Fraction[]): CellValue[][] {
  const lines = [polynomialCells(quotient), polynomialCells(remainder)];
  const width = widest(lines);
  return lines.map((line) => [...line, ...Array.from({ length: width - line.length }, () => 0)]);
}

/** POLYFACTOR's rows: the content first as [1, content], then each factor as [multiplicity, coefficients…], padded with blanks. */
export function factorRows(content: Fraction, factors: readonly IntegerFactor[]): CellValue[][] {
  const rows: CellValue[][] = [
    [1, fractionCell(content)],
    ...factors.map(({ factor, multiplicity }) => [multiplicity, ...factor.map((c) => fractionCell({ numerator: c, denominator: 1n }))]),
  ];
  const width = widest(rows);
  return rows.map((row) => padded(row, width));
}

/** APART's rows: [power, numerator…, base…], each block padded with blanks to the widest of its kind. */
export function partialFractionRows(terms: readonly PartialFraction[]): CellValue[][] {
  const numerators = terms.map((term) => polynomialCells(term.numerator));
  const bases = terms.map((term) => polynomialCells(term.base));
  const [numeratorWidth, baseWidth] = [widest(numerators), widest(bases)];
  return terms.map((term, k) => [term.power, ...padded(numerators[k] ?? [], numeratorWidth), ...padded(bases[k] ?? [], baseWidth)]);
}
