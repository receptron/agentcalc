/**
 * CUMIPMT, CUMPRINC, MIRR, XNPV and XIRR. The rules live in cashFlowMath.ts; this file reads the
 * arguments. MIRR reads its values as IRR does (numbers only). XNPV and XIRR pair each value with
 * its date, so their cells are read as they are: an error is the answer, anything but a number
 * #VALUE!.
 */

import { cellsOf } from "../cellArray";
import { cumulativeInterest, cumulativePrincipal, datedIrr, datedNpv, modifiedIrr } from "../cashFlowMath";
import { isGiven, functionRegistry, requiredArg, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { numberArg, numberArgs } from "./distribution-args";

/** Every cell an argument stands for, as numbers: its first error, or #VALUE! for anything else. */
function numbersOf(arg: string, context: FunctionContext): number[] | SpreadsheetError {
  const value = context.evaluateValue ? context.evaluateValue(arg) : context.evaluateFormula(arg);
  const cells = cellsOf(value);
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  return cells.every((cell) => typeof cell === "number") ? cells.filter((cell): cell is number => typeof cell === "number") : VALUE_ERROR;
}

const cumulativeHandler =
  (rule: typeof cumulativeInterest): FunctionHandler =>
  (args, context) => {
    const values = numberArgs(args, context, 6);
    if (isSpreadsheetErrorValue(values)) return values;
    const [rate = 0, nper = 0, pv = 0, startPeriod = 0, endPeriod = 0, type = 0] = values;
    return rule({ rate, nper, pv, startPeriod, endPeriod, type });
  };

const mirrHandler: FunctionHandler = (args, context) => {
  const values = context.getRangeValues(requiredArg(context, args, 0)).map(toNumber);
  const rates = numberArgs(args.slice(1), context, 2);
  if (isSpreadsheetErrorValue(rates)) return rates;
  const [financeRate = 0, reinvestRate = 0] = rates;
  return modifiedIrr(values, financeRate, reinvestRate);
};

/** XNPV / XIRR's values and dates, or the first error among them. */
function valuesAndDates(args: string[], context: FunctionContext, valuesIndex: number): { values: number[]; dates: number[] } | SpreadsheetError {
  const values = numbersOf(requiredArg(context, args, valuesIndex), context);
  if (isSpreadsheetErrorValue(values)) return values;
  const dates = numbersOf(requiredArg(context, args, valuesIndex + 1), context);
  return isSpreadsheetErrorValue(dates) ? dates : { values, dates };
}

const xnpvHandler: FunctionHandler = (args, context) => {
  const rate = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(rate)) return rate;
  const flows = valuesAndDates(args, context, 1);
  return isSpreadsheetErrorValue(flows) ? flows : datedNpv(rate, flows.values, flows.dates);
};

const xirrHandler: FunctionHandler = (args, context) => {
  const flows = valuesAndDates(args, context, 0);
  if (isSpreadsheetErrorValue(flows)) return flows;
  const guess = isGiven(args, 2) ? numberArg(args, context, 2) : undefined;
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
