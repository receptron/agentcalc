/**
 * SLN, SYD, DB, DDB, EFFECT and NOMINAL. The rules live in depreciation.ts; this file reads the
 * arguments: numbers, an optional one left out taking its default and one written empty being 0
 * (as Excel reads `DB(1000,100,10,1,)`), an error being the answer and text that is no number #VALUE!.
 */

import { decliningBalance, doubleDecliningBalance, effectiveRate, nominalRate, straightLine, sumOfYearsDigits } from "../depreciation";
import { functionRegistry, type FunctionContext, type FunctionHandler, type FunctionDefinition } from "../registry";
import { isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import { numberArg } from "./distribution-args";

type Rule = (values: number[]) => number | SpreadsheetError;

/** `required` numbers and optional ones with `defaults`, or the first error among them. */
export function numbersWithDefaults(args: string[], context: FunctionContext, required: number, defaults: number[]): number[] | SpreadsheetError {
  const read = (index: number, fallback: number | undefined) => {
    if (fallback !== undefined && index >= args.length) return fallback;
    return (args[index]?.trim() ?? "") === "" ? 0 : numberArg(args, context, index);
  };
  const values = [
    ...Array.from({ length: required }, (_, index) => read(index, undefined)),
    ...defaults.map((fallback, offset) => read(required + offset, fallback)),
  ];
  const error = values.find(isSpreadsheetErrorValue);
  return error ?? values.filter((value): value is number => typeof value === "number");
}

/** A handler over `required` numbers and optional ones with `defaults`. */
const numbersThen =
  (required: number, defaults: number[], rule: Rule): FunctionHandler =>
  (args, context) => {
    const values = numbersWithDefaults(args, context, required, defaults);
    return isSpreadsheetErrorValue(values) ? values : rule(values);
  };

const MONTHS_PER_YEAR = 12;
const DDB_FACTOR = 2;

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "SLN",
    handler: numbersThen(3, [], ([cost = 0, salvage = 0, life = 0]) => straightLine(cost, salvage, life)),
    minArgs: 3,
    maxArgs: 3,
    description: "Returns straight-line depreciation for one period",
    examples: ["SLN(30000, 7500, 10)"],
  },
  {
    name: "SYD",
    handler: numbersThen(4, [], ([cost = 0, salvage = 0, life = 0, per = 0]) => sumOfYearsDigits(cost, salvage, life, per)),
    minArgs: 4,
    maxArgs: 4,
    description: "Returns sum-of-years' digits depreciation for a period",
    examples: ["SYD(300000, 75000, 10, 1)"],
  },
  {
    name: "DB",
    readsTrailingEmpty: true,
    handler: numbersThen(4, [MONTHS_PER_YEAR], ([cost = 0, salvage = 0, life = 0, period = 0, month = MONTHS_PER_YEAR]) =>
      decliningBalance(cost, salvage, life, period, month),
    ),
    minArgs: 4,
    maxArgs: 5,
    description: "Returns fixed-declining balance depreciation for a period (the first year month months long)",
    examples: ["DB(1000000, 100000, 6, 1, 7)"],
  },
  {
    name: "DDB",
    readsTrailingEmpty: true,
    handler: numbersThen(4, [DDB_FACTOR], ([cost = 0, salvage = 0, life = 0, period = 0, factor = DDB_FACTOR]) =>
      doubleDecliningBalance(cost, salvage, life, period, factor),
    ),
    minArgs: 4,
    maxArgs: 5,
    description: "Returns double-declining (or factor) balance depreciation for a period",
    examples: ["DDB(2400, 300, 10, 1)", "DDB(2400, 300, 10, 1, 1.5)"],
  },
  {
    name: "EFFECT",
    handler: numbersThen(2, [], ([nominal = 0, periods = 0]) => effectiveRate(nominal, periods)),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the effective annual interest rate of a nominal rate compounded npery times",
    examples: ["EFFECT(0.0525, 4)"],
  },
  {
    name: "NOMINAL",
    handler: numbersThen(2, [], ([effective = 0, periods = 0]) => nominalRate(effective, periods)),
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the nominal annual interest rate of an effective rate compounded npery times",
    examples: ["NOMINAL(0.053543, 4)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Financial" }));
