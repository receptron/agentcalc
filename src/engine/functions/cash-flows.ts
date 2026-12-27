/**
 * CUMIPMT, CUMPRINC, MIRR, XNPV and XIRR. The rules live in cashFlowMath.ts; this file reads the
 * arguments. MIRR reads its values as IRR does (numbers only). XNPV and XIRR pair each value with
 * its date, so their cells are read as they are: an error is the answer, anything but a number
 * #VALUE!, except that XNPV answers #NUM! for a value that is no number, a blank one included.
 */

import { cellsOf } from "../cellArray";
import { datedCashFlows } from "../cashFlowCells";
import { cumulativeInterest, cumulativePrincipal, datedIrr, datedNpv, modifiedIrr, xnpvRateRefused } from "../cashFlowMath";
import { blankAwareRangeReader, functionRegistry, numberFromCalculated, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { soleErrorOfCells } from "./soleError";
import { cashFlowCells } from "./cashFlowArgument";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { numberArg, numberArgs } from "./distribution-args";

/** Every cell an argument stands for, a blank read as 0. */
function cellsOfArgument(arg: string, context: FunctionContext): CellValue[] {
  return cellsOf(context.evaluateValue ? context.evaluateValue(arg) : context.evaluateFormula(arg));
}

/** Every cell an argument stands for, a blank cell of a reference read as "". */
const cellsKeepingBlanks = (arg: string, context: FunctionContext): CellValue[] =>
  isSoleReference(arg) ? blankAwareRangeReader(context)(arg) : cellsOfArgument(arg, context);

const cumulativeHandler =
  (rule: typeof cumulativeInterest): FunctionHandler =>
  (args, context) => {
    const values = numberArgs(args, context, 6);
    if (isSpreadsheetErrorValue(values)) return values;
    const [rate = 0, nper = 0, pv = 0, startPeriod = 0, endPeriod = 0, type = 0] = values;
    return rule({ rate, nper, pv, startPeriod, endPeriod, type });
  };

/** MIRR reads its two rates before its values, as Excel records; values that are one error value are that error. */
const mirrHandler: FunctionHandler = (args, context) => {
  const rates = numberArgs(args.slice(1), context, 2);
  if (isSpreadsheetErrorValue(rates)) return rates;
  const valuesArg = requiredArg(context, args, 0);
  const { cells, numbers } = cashFlowCells(valuesArg, context);
  const valuesError = soleErrorOfCells(cells);
  if (valuesError) return valuesError;
  const [financeRate = 0, reinvestRate = 0] = rates;
  return modifiedIrr(numbers, financeRate, reinvestRate);
};

interface DatedFlows {
  values: number[];
  dates: number[];
}

type ValuesReader = (arg: string, context: FunctionContext) => number[] | SpreadsheetError;

/** XNPV's values: a blank or any other cell that is no number is #NUM!. */
const xnpvValues: ValuesReader = (arg, context) => datedCashFlows(cellsKeepingBlanks(arg, context), NUM_ERROR);

/** XIRR's values: a blank is 0, any other cell that is no number #VALUE!. */
const xirrValues: ValuesReader = (arg, context) => datedCashFlows(cellsOfArgument(arg, context), VALUE_ERROR);

/** XNPV / XIRR's values, read by `readValues`, and dates, or the first error among them. */
function valuesAndDates(args: string[], context: FunctionContext, valuesIndex: number, readValues: ValuesReader): DatedFlows | SpreadsheetError {
  const values = readValues(requiredArg(context, args, valuesIndex), context);
  if (isSpreadsheetErrorValue(values)) return values;
  const dates = datedCashFlows(cellsOfArgument(requiredArg(context, args, valuesIndex + 1), context), VALUE_ERROR);
  return isSpreadsheetErrorValue(dates) ? dates : { values, dates };
}

const xnpvHandler: FunctionHandler = (args, context) => {
  const rate = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(rate)) return rate;
  if (xnpvRateRefused(rate)) return NUM_ERROR;
  const flows = valuesAndDates(args, context, 1, xnpvValues);
  return isSpreadsheetErrorValue(flows) ? flows : datedNpv(rate, flows.values, flows.dates);
};

/** XIRR's guess, read once: a logical is #VALUE!, as in any ToolPak function's number place; anything else a number. */
function xirrGuess(arg: string, context: FunctionContext): number | SpreadsheetError {
  const value = arg.trim() === "" ? 0 : context.evaluateFormula(arg);
  return typeof value === "boolean" ? VALUE_ERROR : numberFromCalculated(arg, value, context);
}

const xirrHandler: FunctionHandler = (args, context) => {
  const flows = valuesAndDates(args, context, 0, xirrValues);
  if (isSpreadsheetErrorValue(flows)) return flows;
  const guess = args.length > 2 ? xirrGuess(requiredArg(context, args, 2), context) : undefined;
  if (isSpreadsheetErrorValue(guess)) return guess;
  return datedIrr(flows.values, flows.dates, guess);
};

const DEFINITIONS: { name: string; handler: FunctionHandler; minArgs: number; maxArgs: number; description: string; examples: string[] }[] = [
  {
    name: "CUMIPMT",
    handler: cumulativeHandler(cumulativeInterest),
    minArgs: 6,
    maxArgs: 6,
    description: "Returns the interest paid on a loan between two periods",
    examples: ["CUMIPMT(0.09/12, 360, 125000, 13, 24, 0)"],
  },
  {
    name: "CUMPRINC",
    handler: cumulativeHandler(cumulativePrincipal),
    minArgs: 6,
    maxArgs: 6,
    description: "Returns the principal paid on a loan between two periods",
    examples: ["CUMPRINC(0.09/12, 360, 125000, 13, 24, 0)"],
  },
  {
    name: "MIRR",
    handler: mirrHandler,
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the modified internal rate of return, outflows financed and inflows reinvested at given rates",
    examples: ["MIRR(A2:A7, 0.1, 0.12)"],
  },
  {
    name: "XNPV",
    handler: xnpvHandler,
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the net present value of cash flows on given dates",
    examples: ["XNPV(0.09, A2:A6, B2:B6)"],
  },
  {
    name: "XIRR",
    handler: xirrHandler,
    minArgs: 2,
    maxArgs: 3,
    description: "Returns the internal rate of return of cash flows on given dates",
    examples: ["XIRR(A2:A6, B2:B6)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Financial" }));
