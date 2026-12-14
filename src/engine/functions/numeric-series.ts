/**
 * NSUM, NPRODUCT and INVLAPLACE: not Excel or Google Sheets functions; a numeric infinite sum and product of
 * a LAMBDA's terms, as mpmath's nsum and nprod, and its numeric inverse Laplace transform by the
 * Gaver–Stehfest method, as mpmath's invertlaplace(method="stehfest"). The rules live in
 * series-acceleration-math.ts, infinite-product-math.ts and gaver-stehfest-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { inverseLaplace } from "./gaver-stehfest-math";
import { functionArg, limitArg } from "./lambda-calculus";
import { finiteProduct, infiniteProduct } from "./infinite-product-math";
import { finiteSum, infiniteSum, type Term } from "./series-acceleration-math";
import { isLeftOut, numberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const [START_INDEX, END_INDEX, METHOD_INDEX] = [1, 2, 2];

interface SeriesRule {
  infinite: (term: Term, start: number) => Read<number>;
  finite: (term: Term, start: number, end: number) => Read<number>;
  combine: (a: number, b: number) => number;
}

const SUM: SeriesRule = { infinite: infiniteSum, finite: finiteSum, combine: (a, b) => a + b };
const PRODUCT: SeriesRule = { infinite: infiniteProduct, finite: finiteProduct, combine: (a, b) => a * b };

/** The series over start … end, either end possibly infinite; a range from +∞ or to −∞ is #NUM!. */
function overRange(rule: SeriesRule, term: Term, start: number, end: number): Read<number> {
  if (start === Infinity || end === -Infinity) return NUM_ERROR;
  if (start > -Infinity && end < Infinity) return rule.finite(term, start, end);
  if (start > -Infinity) return rule.infinite(term, start);
  if (end < Infinity) return rule.infinite((k) => term(end - k), 0);
  const upward = rule.infinite(term, 0);
  if (isSpreadsheetErrorValue(upward)) return upward;
  const downward = rule.infinite((k) => term(-1 - k), 0);
  return isSpreadsheetErrorValue(downward) ? downward : rule.combine(upward, downward);
}

/** NSUM's and NPRODUCT's handler: the LAMBDA, start and end ("inf" when left out). */
const seriesHandler =
  (rule: SeriesRule): FunctionHandler =>
  (args: string[], context: FunctionContext) => {
    const term = functionArg(args, context);
    if (isSpreadsheetErrorValue(term)) return term;
    const start = limitArg(args, context, START_INDEX);
    if (isSpreadsheetErrorValue(start)) return start;
    const end = isLeftOut(args, END_INDEX) ? Infinity : limitArg(args, context, END_INDEX);
    if (isSpreadsheetErrorValue(end)) return end;
    return overRange(rule, term, start, end);
  };

// INVLAPLACE(lambda, t, [method])
const invlaplaceHandler: FunctionHandler = (args, context) => {
  const transform = functionArg(args, context);
  if (isSpreadsheetErrorValue(transform)) return transform;
  const t = numberArg(args, context, 1);
  if (isSpreadsheetErrorValue(t)) return t;
  const method = wordArg(args, context, METHOD_INDEX, ["stehfest"], "stehfest");
  return isSpreadsheetErrorValue(method) ? method : inverseLaplace(transform, t);
};

[
  {
    name: "NSUM",
    handler: seriesHandler(SUM),
    minArgs: 2,
    maxArgs: 3,
    description:
      "Returns the sum of a LAMBDA's terms from start to end (\"inf\" when left out; \"-inf\" for start) as mpmath's nsum, an infinite series by Levin's and Wynn's acceleration; #NUM! when it does not settle",
    examples: ['NSUM(LAMBDA(k, 1/k^2), 1, "inf")', "NSUM(LAMBDA(k, (-1)^k/(2*k+1)), 0)"],
  },
  {
    name: "NPRODUCT",
    handler: seriesHandler(PRODUCT),
    minArgs: 2,
    maxArgs: 3,
    description:
      "Returns the product of a LAMBDA's factors from start to end (\"inf\" when left out) as mpmath's nprod, an infinite product through the sum of its logarithms; #NUM! when it does not settle",
    examples: ["NPRODUCT(LAMBDA(k, 1 - 1/(4*k^2)), 1)", "NPRODUCT(LAMBDA(k, k), 1, 10)"],
  },
  {
    name: "INVLAPLACE",
    handler: invlaplaceHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      'Returns the inverse Laplace transform at t > 0 of a LAMBDA of real s by the Gaver-Stehfest method (method "stehfest"), as mpmath\'s invertlaplace; a few significant digits only',
    examples: ["INVLAPLACE(LAMBDA(s, 1/(s+1)), 2)", 'INVLAPLACE(LAMBDA(s, 1/s^2), 3, "stehfest")'],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Mathematical" }));
