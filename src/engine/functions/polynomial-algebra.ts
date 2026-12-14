/**
 * POLYDIV, POLYGCD, POLYFACTOR and APART: not Excel or Google Sheets functions; exact polynomial algebra
 * over the rationals, as sympy's div, gcd, factor_list and apart, coefficients lowest degree first as the
 * other POLY functions. The rules live in rational-polynomial-math.ts, integer-polynomial-factor-math.ts and
 * partial-fraction-math.ts; reading and laying out cells in polynomial-algebra-cells.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { factorPrimitive, polynomialGcd, rationalContent } from "./integer-polynomial-factor-math";
import { choiceArg } from "./linear-algebra";
import { partialFractions } from "./partial-fraction-math";
import { exactCoefficients, factorRows, firstError, partialFractionRows, polynomialCells, quotientAndRemainderLines } from "./polynomial-algebra-cells";
import type { Fraction } from "./rational-math";
import { polyDivide } from "./rational-polynomial-math";
import { seriesArg, type Series } from "./time-series";

// Factoring is exponential in the worst case, so a larger degree is refused rather than left to run.
const MAX_FACTOR_DEGREE = 60;
const DIVISION_PARTS = ["quotient", "remainder"] as const;

/** An exact polynomial argument with the series it came from, or the error reading it. */
function polynomialArg(args: string[], context: Parameters<FunctionHandler>[1], index: number): { series: Series; exact: Fraction[] } | SpreadsheetError {
  const series = seriesArg(args, context, index);
  if (isSpreadsheetErrorValue(series)) return series;
  return series.values.every(Number.isFinite) ? { series, exact: exactCoefficients(series.values) } : NUM_ERROR;
}

/** A grid answer, or the first #NUM! in it. */
const checked = (grid: CellValue[][]): FormulaValue => firstError(grid.flat()) ?? grid;

/** Lines laid out along the series: rows for a row, columns for a column. */
const linesAlong = (series: Series, lines: CellValue[][]): FormulaValue =>
  checked(series.isRow ? lines : Array.from({ length: Math.max(...lines.map((line) => line.length)) }, (_, k) => lines.map((line) => line[k] ?? 0)));

// POLYDIV(dividend, divisor, [part])
const polydivHandler: FunctionHandler = (args, context) => {
  const dividend = polynomialArg(args, context, 0);
  if (isSpreadsheetErrorValue(dividend)) return dividend;
  const divisor = polynomialArg(args, context, 1);
  if (isSpreadsheetErrorValue(divisor)) return divisor;
  const part = choiceArg(args, context, 2, DIVISION_PARTS);
  if (isSpreadsheetErrorValue(part)) return part;
  if (divisor.exact.length === 0) return DIV_ZERO_ERROR;
  const { quotient, remainder } = polyDivide(dividend.exact, divisor.exact);
  if (part === undefined) return linesAlong(dividend.series, quotientAndRemainderLines(quotient, remainder));
  return linesAlong(dividend.series, [polynomialCells(part === "quotient" ? quotient : remainder)]);
};

// POLYGCD(a, b)
const polygcdHandler: FunctionHandler = (args, context) => {
  const a = polynomialArg(args, context, 0);
  if (isSpreadsheetErrorValue(a)) return a;
  const b = polynomialArg(args, context, 1);
  if (isSpreadsheetErrorValue(b)) return b;
  return linesAlong(a.series, [polynomialCells(polynomialGcd(a.exact, b.exact))]);
};

// POLYFACTOR(coefficients)
const polyfactorHandler: FunctionHandler = (args, context) => {
  const polynomial = polynomialArg(args, context, 0);
  if (isSpreadsheetErrorValue(polynomial)) return polynomial;
  if (polynomial.exact.length - 1 > MAX_FACTOR_DEGREE) return NUM_ERROR;
  const { content, primitive } = rationalContent(polynomial.exact);
  const factors = factorPrimitive(primitive);
  return factors === null ? NUM_ERROR : checked(factorRows(content, factors));
};

// APART(numerator, denominator)
const apartHandler: FunctionHandler = (args, context) => {
  const numerator = polynomialArg(args, context, 0);
  if (isSpreadsheetErrorValue(numerator)) return numerator;
  const denominator = polynomialArg(args, context, 1);
  if (isSpreadsheetErrorValue(denominator)) return denominator;
  if (denominator.exact.length === 0) return DIV_ZERO_ERROR;
  if (denominator.exact.length - 1 > MAX_FACTOR_DEGREE) return NUM_ERROR;
  const terms = partialFractions(numerator.exact, denominator.exact);
  if (terms === null) return NUM_ERROR;
  return checked(partialFractionRows(terms.length > 0 ? terms : [{ numerator: [], base: [{ numerator: 1n, denominator: 1n }], power: 1 }]));
};

[
  {
    name: "POLYDIV",
    handler: polydivHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      'Returns the quotient and remainder of one polynomial by another, coefficients lowest degree first, exact over the rationals as sympy\'s div; part "quotient" or "remainder" answers one; spills along the dividend',
    examples: ["POLYDIV({-6,11,-6,1}, {-1,1})", 'POLYDIV(A2:A6, B2:B4, "remainder")'],
  },
  {
    name: "POLYGCD",
    handler: polygcdHandler,
    minArgs: 2,
    maxArgs: 2,
    description:
      "Returns the greatest common divisor of two polynomials, coefficients lowest degree first, as sympy's gcd: over the integers when all coefficients are whole, else monic over the rationals; spills",
    examples: ["POLYGCD({-1,0,1}, {1,2,1})", "POLYGCD(A2:A6, B2:B6)"],
  },
  {
    name: "POLYFACTOR",
    handler: polyfactorHandler,
    minArgs: 1,
    maxArgs: 1,
    description:
      "Returns the factorization over the integers as sympy's factor_list: a first row [1, content], then a row [multiplicity, coefficients lowest degree first] per irreducible factor; spills",
    examples: ["POLYFACTOR({-6,11,-6,1})", "POLYFACTOR(A2:A10)"],
  },
  {
    name: "APART",
    handler: apartHandler,
    minArgs: 2,
    maxArgs: 2,
    description:
      "Returns the partial fractions of numerator/denominator over the rationals as sympy's apart, a row [power, numerator coefficients, base coefficients] per term, the polynomial part over the base 1; spills",
    examples: ["APART({1}, {0,-1,0,1})", "APART(A2:A4, B2:B6)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Mathematical", spills: true }));
