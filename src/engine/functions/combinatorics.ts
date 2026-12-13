/**
 * COMBINATIONS, PERMUTATIONS and CARTESIAN (Python's itertools), SETUNION, SETINTERSECT and SETDIFF
 * (numpy's set routines) and STIRLING2, BELL and CATALAN (sympy); none is an Excel function. The
 * rules live in combinatorial-enumeration-math.ts, set-operations-math.ts and combinatorial-numbers-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { bell, catalan, stirling2 } from "./combinatorial-numbers-math";
import { cartesianRows, combinationRows, listItems, permutationRows, presentCells } from "./combinatorial-enumeration-math";
import { setColumn, type SetOperation } from "./set-operations-math";
import { allRead, booleanArg, cellGrid, isLeftOut, numberArg } from "./table-args";

const SIZE_AT = 1;
const SECOND_LIST_AT = 1;
const SORTED_AT = 2;
const MAX_LISTS = 255;

const itemsAt = (args: string[], context: FunctionContext, at: number): CellValue[] | SpreadsheetError => listItems(cellGrid(args, context, at));

type Enumeration = (items: readonly CellValue[], size: number) => CellArray | SpreadsheetError;

/** items and k read, k the number of items when it may be and is left out. */
const enumerating =
  (rule: Enumeration, sizeDefaultsToAll: boolean): FunctionHandler =>
  (args, context) => {
    const items = itemsAt(args, context, 0);
    if (isSpreadsheetErrorValue(items)) return items;
    const size = sizeDefaultsToAll && isLeftOut(args, SIZE_AT) ? items.length : numberArg(args, context, SIZE_AT);
    return isSpreadsheetErrorValue(size) ? size : rule(items, size);
  };

// CARTESIAN(list1, [list2], …)
const cartesianHandler: FunctionHandler = (args, context) => {
  const lists = allRead(args.map((_, at) => itemsAt(args, context, at)));
  return isSpreadsheetErrorValue(lists) ? lists : cartesianRows(lists);
};

// SETUNION / SETINTERSECT / SETDIFF(a, b, [sorted])
const setHandler =
  (operation: SetOperation): FunctionHandler =>
  (args, context) => {
    const sorted = booleanArg(args, context, SORTED_AT, true);
    if (isSpreadsheetErrorValue(sorted)) return sorted;
    const lists = allRead([presentCells(cellGrid(args, context, 0)), presentCells(cellGrid(args, context, SECOND_LIST_AT))]);
    if (isSpreadsheetErrorValue(lists)) return lists;
    const [a = [], b = []] = lists;
    return setColumn(a, b, operation, sorted);
  };

// STIRLING2(n, k), BELL(n), CATALAN(n)
const countHandler =
  (rule: (...values: number[]) => number | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const values = allRead(args.map((_, at) => numberArg(args, context, at)));
    return isSpreadsheetErrorValue(values) ? values : rule(...values);
  };

const LISTS = { category: "Mathematical", spills: true };
const SETS = { category: "Lookup & Reference", spills: true };
const COUNTS = { category: "Mathematical" };

functionRegistry.register({
  name: "COMBINATIONS",
  handler: enumerating(combinationRows, false),
  minArgs: 2,
  maxArgs: 2,
  description:
    "Every choice of k of the items, a row each in the order Python's itertools.combinations lists them (by the items' positions); the items read across each row, blanks left out; k below 1 or past the items, or more rows than the sheet holds (counted first, as COMBIN counts them), #NUM!; spills (not an Excel function)",
  examples: ["COMBINATIONS(A2:A6, 2)"],
  ...LISTS,
});

functionRegistry.register({
  name: "PERMUTATIONS",
  handler: enumerating(permutationRows, true),
  minArgs: 1,
  maxArgs: 2,
  description:
    "Every ordering of k of the items (all of them when k is left out), a row each in the order Python's itertools.permutations lists them; k below 1 or past the items, or more rows than the sheet holds (counted first, as PERMUT counts them), #NUM!; spills (not an Excel function)",
  examples: ["PERMUTATIONS(A2:A5)", "PERMUTATIONS(A2:A6, 2)"],
  ...LISTS,
});

functionRegistry.register({
  name: "CARTESIAN",
  handler: cartesianHandler,
  minArgs: 1,
  maxArgs: MAX_LISTS,
  description:
    "Every way to take one item from each list, a row each and a column per list, in the order Python's itertools.product lists them (the last list varying fastest), as a full factorial design; blanks left out; more rows than the sheet holds #NUM!; spills (not an Excel function)",
  examples: ["CARTESIAN(A2:A4, B2:B3, C2:C5)"],
  ...LISTS,
});

const SET_DESCRIPTIONS: [string, SetOperation, string][] = [
  ["SETUNION", "union", "The values in either list, as numpy's union1d"],
  ["SETINTERSECT", "intersect", "The values in both lists, as numpy's intersect1d"],
  ["SETDIFF", "diff", "The values of the first list that are not in the second, as numpy's setdiff1d"],
];

SET_DESCRIPTIONS.forEach(([name, operation, what]) =>
  functionRegistry.register({
    name,
    handler: setHandler(operation),
    minArgs: 2,
    maxArgs: 3,
    description: `${what}: each value once, compared as XMATCH compares them (text without regard to case, a number only by value); sorted as SORT sorts them, or in the order first met when sorted is FALSE; blanks left out; none left #CALC!; spills a column (not an Excel function)`,
    examples: [`${name}(A2:A500, B2:B800)`, `${name}(A2:A500, B2:B800, FALSE)`],
    ...SETS,
  }),
);

functionRegistry.register({
  name: "STIRLING2",
  handler: countHandler(stirling2),
  minArgs: 2,
  maxArgs: 2,
  description:
    "The Stirling number of the second kind, the ways to split n things into k non-empty groups, as sympy's stirling(n, k); exact, past 2^53 #NUM!; k past n is 0; arguments truncated as COMBIN truncates them, a negative one #NUM! (not an Excel function)",
  examples: ["STIRLING2(10, 3)"],
  ...COUNTS,
});

functionRegistry.register({
  name: "BELL",
  handler: countHandler(bell),
  minArgs: 1,
  maxArgs: 1,
  description:
    "The Bell number, the ways to split n things into non-empty groups, as sympy's bell(n); exact, past 2^53 #NUM!; a negative n #NUM! (not an Excel function)",
  examples: ["BELL(10)"],
  ...COUNTS,
});

functionRegistry.register({
  name: "CATALAN",
  handler: countHandler(catalan),
  minArgs: 1,
  maxArgs: 1,
  description: "The Catalan number C(2n, n)/(n + 1), as sympy's catalan(n); exact, past 2^53 #NUM!; a negative n #NUM! (not an Excel function)",
  examples: ["CATALAN(10)"],
  ...COUNTS,
});
