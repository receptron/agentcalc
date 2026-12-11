/**
 * POLYFIT, POLYVAL, POLYROOTS, POLYDER and POLYINT: not Excel or Google Sheets functions; they answer what
 * numpy.polynomial.polynomial's polyfit, polyval, polyroots, polyder and polyint do, coefficients lowest
 * degree first. Coefficients, x, y and weights are series, read as INTERP reads its known points; an answer
 * of coefficients or roots is laid out along the series it came from. A complex root is complex text as
 * the IM functions write it. The rules live in polynomial-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { writeComplex } from "./complex-math";
import { polynomialAt, polynomialDerivative, polynomialFit, polynomialIntegral, polynomialRoots } from "./polynomial-math";
import { allRead, isLeftOut, numberArg, numberCellsArg, optionalNumberArg, type Read } from "./table-args";
import { alongSeries, seriesArg, type Series } from "./time-series";

const ONE_STEP = 1;

/** A series answer laid out along `series`, or the rule's error. */
const along = (series: Series, answer: readonly CellValue[] | SpreadsheetError): FormulaValue =>
  isSpreadsheetErrorValue(answer) ? answer : alongSeries(series, [...answer]);

/** The series at `index`, or undefined when it is left out. */
const optionalSeriesArg = (args: string[], context: FunctionContext, index: number): Read<Series> | undefined =>
  isLeftOut(args, index) ? undefined : seriesArg(args, context, index);

// POLYFIT(x, y, degree, [weights])
const polyfitHandler: FunctionHandler = (args, context) => {
  const xs = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(xs)) return xs;
  const ys = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(ys)) return ys;
  const degree = numberArg(args, context, 2);
  if (isSpreadsheetErrorValue(degree)) return degree;
  const weights = optionalSeriesArg(args, context, 3);
  if (isSpreadsheetErrorValue(weights)) return weights;
  return along(xs, polynomialFit({ xs: xs.values, ys: ys.values, weights: weights?.values }, degree));
};

// POLYVAL(x, coefficients): each x answered in its place.
const polyvalHandler: FunctionHandler = (args, context) => {
  const xs = numberCellsArg(args, context, 0);
  const sole = xs.length === 1 && xs[0]?.length === 1 ? xs[0][0] : undefined;
  if (sole !== undefined && isSpreadsheetErrorValue(sole)) return sole;
  const coefficients = seriesArg(args, context, 1);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const answers = xs.map((row) => row.map((x) => (isSpreadsheetErrorValue(x) ? x : finiteOrNum(polynomialAt(coefficients.values, x)))));
  return sole === undefined ? answers : (answers[0]?.[0] ?? sole);
};

const rootCell = (root: { re: number; im: number }): CellValue => (root.im === 0 ? root.re + 0 : writeComplex(root, "i"));

// POLYROOTS(coefficients)
const polyrootsHandler: FunctionHandler = (args, context) => {
  const coefficients = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const roots = polynomialRoots(coefficients.values);
  return along(coefficients, isSpreadsheetErrorValue(roots) ? roots : roots.map(rootCell));
};

// POLYDER(coefficients, [m])
const polyderHandler: FunctionHandler = (args, context) => {
  const coefficients = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const m = optionalNumberArg(args, context, 1, ONE_STEP);
  return isSpreadsheetErrorValue(m) ? m : along(coefficients, polynomialDerivative(coefficients.values, m));
};

/** POLYINT's integration constants: none when left out, else one value or each cell of a range or array. */
const constantsArg = (args: string[], context: FunctionContext): Read<number[]> => (isLeftOut(args, 2) ? [] : allRead(numberCellsArg(args, context, 2).flat()));

// POLYINT(coefficients, [m], [constants])
const polyintHandler: FunctionHandler = (args, context) => {
  const coefficients = seriesArg(args, context, 0);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const m = optionalNumberArg(args, context, 1, ONE_STEP);
  if (isSpreadsheetErrorValue(m)) return m;
  const constants = constantsArg(args, context);
  return isSpreadsheetErrorValue(constants) ? constants : along(coefficients, polynomialIntegral(coefficients.values, m, constants));
};

[
  {
    name: "POLYFIT",
    handler: polyfitHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      "Returns the least-squares polynomial coefficients of the given degree, lowest degree first, as numpy.polynomial.polynomial.polyfit; weights multiply each point's row; spills along x",
    examples: ["POLYFIT(A2:A20, B2:B20, 2)", "POLYFIT(A2:A20, B2:B20, 3, C2:C20)"],
  },
  {
    name: "POLYVAL",
    handler: polyvalHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the polynomial with coefficients lowest degree first at x, as numpy.polynomial.polynomial.polyval; an array of x answers each",
    examples: ["POLYVAL(2, {1,2,3})", "POLYVAL(A2:A20, POLYFIT(A2:A20, B2:B20, 2))"],
  },
  {
    name: "POLYROOTS",
    handler: polyrootsHandler,
    minArgs: 1,
    maxArgs: 1,
    description:
      "Returns the roots of the polynomial with coefficients lowest degree first, sorted by real then imaginary part, a complex root as complex text, as numpy.polynomial.polynomial.polyroots; spills",
    examples: ["POLYROOTS({6,-5,1})", "POLYROOTS(A2:A5)"],
  },
  {
    name: "POLYDER",
    handler: polyderHandler,
    minArgs: 1,
    maxArgs: 2,
    description: "Returns the coefficients of the m-th derivative (m 1 by default), lowest degree first, as numpy.polynomial.polynomial.polyder; spills",
    examples: ["POLYDER({1,2,3})", "POLYDER(A2:A5, 2)"],
  },
  {
    name: "POLYINT",
    handler: polyintHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Returns the coefficients of the m-th antiderivative (m 1 by default), lowest degree first, each integration's constant its value at 0, as numpy.polynomial.polynomial.polyint; spills",
    examples: ["POLYINT({1,2,3})", "POLYINT(A2:A5, 2, {1,0})"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Mathematical", spills: true }));
