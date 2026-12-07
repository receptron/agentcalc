/**
 * Financial Functions
 */

import {
  numberArgument,
  functionRegistry,
  answersTable,
  blankAwareRangeReader,
  rawRangeReader,
  requiredArg,
  toNumber,
  type FunctionContext,
  type FunctionHandler,
} from "../registry";
import { isSoleReference } from "../spillCandidate";
import { referencedCashFlows } from "../cashFlowCells";
import { annuityAnswer, discountVanishes, paymentRefused, paymentTiming, periodInRange } from "../annuityChecks";
import { dayFirst, toScalarNumber } from "../numericCoercion";
import { isFormulaError } from "../formulaError";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { soleErrorOfCells } from "./soleError";
import { computeFv, computePmt, computeIpmt, computePpmt, computePv, computeNper, computeRate, computeNpv, computeIrr } from "../financial-math";

// The annuity functions all read some mandatory numeric operands followed by
// optional ones with defaults, evaluated left to right. An argument left empty
// (`PMT(0.1,10,100,,1)`) is its default, 0 for a required one; an error argument
// is the answer, and text that is no number is #VALUE!.
const readNumericArgs = (args: string[], context: FunctionContext, requiredCount: number, optionalDefaults: number[]): number[] | SpreadsheetError => {
  // A required argument missing altogether still fails (requiredArg); one written empty is 0.
  const readAt = (index: number, fallback: number) =>
    index < args.length && (args[index]?.trim() ?? "") === ""
      ? fallback
      : toScalarNumber(context.evaluateFormula(requiredArg(context, args, index)), dayFirst(context));
  const required = Array.from({ length: requiredCount }, (_, index) => readAt(index, 0));
  const optional = optionalDefaults.map((fallback, offset) => (args.length > requiredCount + offset ? readAt(requiredCount + offset, fallback) : fallback));
  const values = [...required, ...optional];
  return values.find(isSpreadsheetErrorValue) ?? values.filter((value): value is number => typeof value === "number");
};

/** An annuity handler: its numbers read, then `compute` (which normalises type), the answer checked. */
const annuityHandler =
  (
    requiredCount: number,
    optionalDefaults: number[],
    compute: (values: number[]) => number,
    rateOf: (values: number[]) => number,
    dividesByZero: (values: number[]) => boolean = () => false,
  ): FunctionHandler =>
  (args, context) => {
    const values = readNumericArgs(args, context, requiredCount, optionalDefaults);
    if (isSpreadsheetErrorValue(values)) return values;
    return annuityAnswer(compute(values), rateOf(values), dividesByZero(values));
  };

/**
 * FV - Future Value
 * Calculates the future value of an investment based on periodic, constant payments and a constant interest rate.
 * FV(rate, nper, pmt, [pv], [type])
 * - rate: Interest rate per period
 * - nper: Total number of payment periods
 * - pmt: Payment made each period (negative for outflows)
 * - pv: Present value (optional, default 0)
 * - type: 0 = end of period, 1 = beginning of period (optional, default 0)
 */
const fvHandler = annuityHandler(
  3,
  [0, 0],
  ([rate = 0, nper = 0, pmt = 0, pv = 0, type = 0]) => computeFv(rate, nper, pmt, pv, paymentTiming(type)),
  ([rate = 0]) => rate,
);

/**
 * PV - Present Value
 * Calculates the present value of an investment based on periodic, constant payments and a constant interest rate.
 * PV(rate, nper, pmt, [fv], [type])
 */
const pvHandler = annuityHandler(
  3,
  [0, 0],
  ([rate = 0, nper = 0, pmt = 0, fv = 0, type = 0]) => computePv(rate, nper, pmt, fv, paymentTiming(type)),
  ([rate = 0]) => rate,
  ([rate = 0, nper = 0]) => discountVanishes(rate, nper),
);

/**
 * PMT - Payment
 * Calculates the payment for a loan based on constant payments and a constant interest rate.
 * PMT(rate, nper, pv, [fv], [type])
 */
const pmtHandler: FunctionHandler = (args, context) => {
  const values = readNumericArgs(args, context, 3, [0, 0]);
  if (isSpreadsheetErrorValue(values)) return values;
  const [rate = 0, nper = 0, pv = 0, fv = 0, type = 0] = values;
  if (paymentRefused(rate, nper)) return NUM_ERROR;
  return annuityAnswer(computePmt(rate, nper, pv, fv, paymentTiming(type)), rate);
};

/**
 * NPER - Number of Periods
 * Calculates the number of periods for an investment based on periodic, constant payments and a constant interest rate.
 * NPER(rate, pmt, pv, [fv], [type]). With no rate, it divides by the payment.
 */
const nperHandler = annuityHandler(
  3,
  [0, 0],
  ([rate = 0, pmt = 0, pv = 0, fv = 0, type = 0]) => computeNper(rate, pmt, pv, fv, paymentTiming(type)),
  ([rate = 0]) => rate,
  ([rate = 0, pmt = 0]) => rate === 0 && pmt === 0,
);

/**
 * RATE - Interest Rate
 * Calculates the interest rate per period of an annuity.
 * RATE(nper, pmt, pv, [fv], [type], [guess])
 */
const rateHandler: FunctionHandler = (args, context) => {
  const values = readNumericArgs(args, context, 3, [0, 0, 0.1]);
  if (isSpreadsheetErrorValue(values)) return values;
  const [nper = 0, pmt = 0, pv = 0, fv = 0, type = 0, guess = 0.1] = values;
  return computeRate(nper, pmt, pv, fv, paymentTiming(type), guess);
};

// IPMT and PPMT take the SAME six operands — (rate, per, nper, pv, [fv], [type])
// — and differ only in which annuity component they compute. One factory parses
// the shared shape so the two handlers can't drift in their optional-arg defaults.
type PeriodicComponent = (rate: number, per: number, nper: number, pv: number, fv: number, type: number) => number;

const makePeriodicComponentHandler =
  (compute: PeriodicComponent): FunctionHandler =>
  (args, context) => {
    const values = readNumericArgs(args, context, 4, [0, 0]);
    if (isSpreadsheetErrorValue(values)) return values;
    const [rate = 0, per = 0, nper = 0, pv = 0, fv = 0, type = 0] = values;
    if (!periodInRange(per, nper)) return NUM_ERROR;
    return annuityAnswer(compute(rate, per, nper, pv, fv, paymentTiming(type)), rate);
  };

/**
 * IPMT - Interest Payment
 * Calculates the interest payment for a given period for an investment based on periodic, constant payments and a constant interest rate.
 * IPMT(rate, per, nper, pv, [fv], [type])
 */
const ipmtHandler: FunctionHandler = makePeriodicComponentHandler(computeIpmt);

/**
 * PPMT - Principal Payment
 * Calculates the payment on the principal for a given period for an investment based on periodic, constant payments and a constant interest rate.
 * PPMT(rate, per, nper, pv, [fv], [type])
 */
const ppmtHandler: FunctionHandler = makePeriodicComponentHandler(computePpmt);

/**
 * NPV - Net Present Value
 * Calculates the net present value of an investment based on a discount rate and a series of future cash flows.
 * NPV(rate, value1, [value2], ...)
 */
// Flatten NPV's value arguments into one ordered list of numeric cash flows. The order defines each
// flow's discount period, so ranges and the scalars after them must stay in argument order.
// A reference (one cell or a range) gives its numbers; its blanks, text and logical values are left
// out, and an error among its cells is the answer, as Excel answers `=NPV(0.1,B1:B3)` with B2 `=1/0`.
// A value written directly counts only when it is a number: Microsoft's NPV page ignores logical
// values, text (even of a number) and error values among the arguments.
function collectCashFlows(valueArgs: string[], context: FunctionContext): number[] | SpreadsheetError {
  const flows: number[] = [];
  const failure = valueArgs.reduce<SpreadsheetError | null>((failed, arg) => {
    if (failed !== null) return failed;
    const more = argumentCashFlows(arg, context);
    if (isSpreadsheetErrorValue(more)) return more;
    flows.push(...more);
    return null;
  }, null);
  return failure ?? flows;
}

function argumentCashFlows(arg: string, context: FunctionContext): number[] | SpreadsheetError {
  if (isSoleReference(arg)) return referencedCashFlows(blankAwareRangeReader(context)(arg));
  return arg.includes(":") || answersTable(arg) ? context.getRangeValues(arg).map(toNumber) : directCashFlow(arg, context);
}

/** A value written directly, as a cash flow or none: a calculation that fails (`1/0`) is an error
 *  value too, and is left out like one. */
function directCashFlow(arg: string, context: FunctionContext): number[] {
  try {
    const value = context.evaluateFormula(arg);
    return typeof value === "number" ? [value] : [];
  } catch (failure) {
    if (isFormulaError(failure)) return [];
    throw failure;
  }
}

const npvHandler: FunctionHandler = (args, context) => {
  const rate = toScalarNumber(context.evaluateFormula(requiredArg(context, args, 0)), dayFirst(context));
  if (isSpreadsheetErrorValue(rate)) return rate;
  const flows = collectCashFlows(args.slice(1), context);
  return isSpreadsheetErrorValue(flows) ? flows : annuityAnswer(computeNpv(rate, flows), rate);
};

/**
 * IRR - Internal Rate of Return
 * Calculates the internal rate of return for a series of cash flows.
 * IRR(values, [guess])
 */
/** IRR reads its guess before its values, as Excel records; values that are one error value are #VALUE!. */
const irrHandler: FunctionHandler = (args, context) => {
  const guessGiven = args.length === 2;
  const guess = guessGiven ? numberArgument(requiredArg(context, args, 1), context) : 0.1;
  const valuesArg = requiredArg(context, args, 0);
  if (soleErrorOfCells(rawRangeReader(context)(valuesArg))) return VALUE_ERROR;
  const values = context.getRangeValues(valuesArg).map(toNumber);
  // No number to work on, as when every value is text, is Excel's #NUM!.
  return values.length === 0 ? NUM_ERROR : computeIrr(values, guess, guessGiven);
};

// Register all financial functions
functionRegistry.register({
  name: "FV",
  handler: fvHandler,
  minArgs: 3,
  maxArgs: 5,
  description: "Calculates the future value of an investment based on periodic, constant payments and a constant interest rate",
  examples: ["FV(0.06/12, 12, -100, -1000, 1)", "FV(A1, A2, A3)"],
  category: "Financial",
});

functionRegistry.register({
  name: "PV",
  handler: pvHandler,
  minArgs: 3,
  maxArgs: 5,
  description: "Calculates the present value of an investment based on periodic, constant payments and a constant interest rate",
  examples: ["PV(0.08/12, 12*20, 500, 0, 0)", "PV(A1, A2, A3)"],
  category: "Financial",
});

functionRegistry.register({
  name: "PMT",
  handler: pmtHandler,
  minArgs: 3,
  maxArgs: 5,
  description: "Calculates the payment for a loan based on constant payments and a constant interest rate",
  examples: ["PMT(0.06/12, 30*12, 250000)", "PMT(A1, A2, A3)"],
  category: "Financial",
});

functionRegistry.register({
  name: "NPER",
  handler: nperHandler,
  minArgs: 3,
  maxArgs: 5,
  description: "Calculates the number of periods for an investment based on periodic, constant payments and a constant interest rate",
  examples: ["NPER(0.06/12, -1000, 50000, 0, 0)", "NPER(A1, A2, A3)"],
  category: "Financial",
});

functionRegistry.register({
  name: "RATE",
  handler: rateHandler,
  minArgs: 3,
  maxArgs: 6,
  description: "Calculates the interest rate per period of an annuity using iteration",
  examples: ["RATE(12, -100, 1000, 0, 0, 0.1)", "RATE(A1, A2, A3)"],
  category: "Financial",
});

functionRegistry.register({
  name: "IPMT",
  handler: ipmtHandler,
  minArgs: 4,
  maxArgs: 6,
  description: "Calculates the interest payment for a given period for an investment",
  examples: ["IPMT(0.06/12, 1, 30*12, 250000)", "IPMT(A1, A2, A3, A4)"],
  category: "Financial",
});

functionRegistry.register({
  name: "PPMT",
  handler: ppmtHandler,
  minArgs: 4,
  maxArgs: 6,
  description: "Calculates the payment on the principal for a given period for an investment",
  examples: ["PPMT(0.06/12, 1, 30*12, 250000)", "PPMT(A1, A2, A3, A4)"],
  category: "Financial",
});

functionRegistry.register({
  name: "NPV",
  handler: npvHandler,
  minArgs: 2,
  description: "Calculates the net present value of an investment based on a discount rate and a series of future cash flows",
  examples: ["NPV(0.1, -10000, 3000, 4200, 6800)", "NPV(A1, B1:B10)"],
  category: "Financial",
});

functionRegistry.register({
  name: "IRR",
  handler: irrHandler,
  minArgs: 1,
  maxArgs: 2,
  description: "Calculates the internal rate of return for a series of cash flows",
  examples: ["IRR(A1:A5, 0.1)", "IRR(B1:B10)"],
  category: "Financial",
});
