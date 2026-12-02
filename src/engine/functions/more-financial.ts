/**
 * VDB, FVSCHEDULE, PDURATION, RRI, ISPMT, DOLLARDE and DOLLARFR. The rules live in
 * variableDepreciation.ts and moreFinancialMath.ts; this file reads the arguments as the
 * depreciation functions do: numbers, an error being the answer, text that is no number #VALUE!.
 */

import { cellsOf } from "../cellArray";
import { decimalDollar, equivalentRate, fractionalDollar, interestOfEvenPrincipal, periodsToGrow, scheduledFutureValue } from "../moreFinancialMath";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isSoleReference } from "../spillCandidate";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { variableDecliningBalance } from "../variableDepreciation";
import { booleanArg, numberArg, numericHandler } from "./distribution-args";
import { numbersWithDefaults } from "./depreciation";

const VDB_REQUIRED = 5;
const VDB_FACTOR = 2;
const NO_SWITCH_INDEX = 6;

/** VDB's no_switch: FALSE when left out or written empty, else read as Excel's truthiness. */
function noSwitchArg(args: string[], context: FunctionContext): boolean | SpreadsheetError {
  const written = args[NO_SWITCH_INDEX]?.trim() ?? "";
  return written === "" ? false : booleanArg(args, context, NO_SWITCH_INDEX);
}

const vdbHandler: FunctionHandler = (args, context) => {
  const values = numbersWithDefaults(args.slice(0, NO_SWITCH_INDEX), context, VDB_REQUIRED, [VDB_FACTOR]);
  if (isSpreadsheetErrorValue(values)) return values;
  const noSwitch = noSwitchArg(args, context);
  if (isSpreadsheetErrorValue(noSwitch)) return noSwitch;
  const [cost = 0, salvage = 0, life = 0, start = 0, end = 0, factor = VDB_FACTOR] = values;
  return variableDecliningBalance({ cost, salvage, life, start, end, factor, noSwitch });
};

/** A schedule rate: a number, an error itself, a blank cell 0 (no interest), anything else #VALUE!.
 *  A blank cell reaches here as "", so "" is blank only in a reference; in an array or a calculation
 *  it is text. A cell whose formula answers "" reads as blank too, as the engine cannot tell them apart. */
const scheduleRate =
  (readsCells: boolean) =>
  (cell: unknown): number | SpreadsheetError => {
    if (typeof cell === "number" || isSpreadsheetErrorValue(cell)) return cell;
    return readsCells && (cell === "" || cell === null || cell === undefined) ? 0 : VALUE_ERROR;
  };

/** Every rate of FVSCHEDULE's schedule, or the first error among them. */
function scheduleRates(arg: string, context: FunctionContext): number[] | SpreadsheetError {
  const value = context.evaluateValue ? context.evaluateValue(arg) : context.evaluateFormula(arg);
  const rates = cellsOf(value).map(scheduleRate(isSoleReference(arg)));
  const error = rates.find(isSpreadsheetErrorValue);
  return error ?? rates.filter((rate): rate is number => typeof rate === "number");
}

const fvScheduleHandler: FunctionHandler = (args, context) => {
  const principal = numberArg(args, context, 0);
  if (isSpreadsheetErrorValue(principal)) return principal;
  const rates = scheduleRates(requiredArg(context, args, 1), context);
  return isSpreadsheetErrorValue(rates) ? rates : scheduledFutureValue(principal, rates);
};

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "VDB",
    handler: vdbHandler,
    minArgs: 5,
    maxArgs: 7,
    description: "Returns declining balance depreciation between two periods, switching to straight line unless no_switch is TRUE",
    examples: ["VDB(2400, 300, 10, 0, 1)", "VDB(2400, 300, 120, 6, 18, 1.5)"],
  },
  {
    name: "FVSCHEDULE",
    handler: fvScheduleHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the future value of a principal compounded at each rate of a schedule in turn",
    examples: ["FVSCHEDULE(1, {0.09, 0.11, 0.1})"],
  },
  {
    name: "PDURATION",
    handler: numericHandler(3, ([rate = 0, pv = 0, fv = 0]) => periodsToGrow(rate, pv, fv)),
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the number of periods an investment at a rate takes to reach a value",
    examples: ["PDURATION(0.025, 2000, 2200)"],
  },
  {
    name: "RRI",
    handler: numericHandler(3, ([nper = 0, pv = 0, fv = 0]) => equivalentRate(nper, pv, fv)),
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the interest rate per period that grows a present value to a future value",
    examples: ["RRI(96, 10000, 11000)"],
  },
  {
    name: "ISPMT",
    handler: numericHandler(4, ([rate = 0, per = 0, nper = 0, pv = 0]) => interestOfEvenPrincipal(rate, per, nper, pv)),
    minArgs: 4,
    maxArgs: 4,
    description: "Returns the interest paid in a period of a loan repaid in even principal payments",
    examples: ["ISPMT(0.1/12, 1, 36, 8000000)"],
  },
  {
    name: "DOLLARDE",
    handler: numericHandler(2, ([price = 0, fraction = 0]) => decimalDollar(price, fraction)),
    minArgs: 2,
    maxArgs: 2,
    description: "Converts a price written in fractions of a dollar to a decimal price",
    examples: ["DOLLARDE(1.02, 16)"],
  },
  {
    name: "DOLLARFR",
    handler: numericHandler(2, ([price = 0, fraction = 0]) => fractionalDollar(price, fraction)),
    minArgs: 2,
    maxArgs: 2,
    description: "Converts a decimal price to one written in fractions of a dollar",
    examples: ["DOLLARFR(1.125, 16)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Financial" }));
