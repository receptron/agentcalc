/**
 * BLACKSCHOLES, IMPLIEDVOL and BINOMIAL.OPTION: not Excel or Sheets functions; QuantLib's Black-Scholes-Merton
 * prices and Greeks, implied volatility, and Cox-Ross-Rubinstein binomial price of a vanilla option with a
 * continuous dividend yield. The rules live in black-scholes-math.ts and binomial-option-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { finiteOrNum, isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { binomialOptionPrice, MAX_TREE_STEPS, MIN_TREE_STEPS, OPTION_EXERCISES } from "./binomial-option-math";
import { blackScholes, impliedVolatility, isPriceable, OPTION_OUTPUTS, OPTION_TYPES, type OptionTerms } from "./black-scholes-math";
import { allRead, numberArg, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const DEFAULT_STEPS = 100;
// The places after the six terms (type, S, K, T, r, σ): the dividend yield, then the function's own option.
const DIVIDEND_AT = 6;
// The five numbers after the type: S, K, T, r, σ (BLACKSCHOLES, BINOMIAL.OPTION) or the price, S, K, T, r (IMPLIEDVOL).
const TERM_PLACES = [1, 2, 3, 4, 5];
const OPTION_AT = 7;
const STEPS_AT = 7;
const EXERCISE_AT = 8;

/** The numbers at `positions`, then the dividend yield (left out, 0): the first error among them is the answer. */
function numbersWithDividend(args: string[], context: FunctionContext, positions: readonly number[]): Read<{ numbers: number[]; dividend: number }> {
  const numbers = allRead(positions.map((at) => numberArg(args, context, at)));
  if (isSpreadsheetErrorValue(numbers)) return numbers;
  const dividend = optionalNumberArg(args, context, DIVIDEND_AT, 0);
  return isSpreadsheetErrorValue(dividend) ? dividend : { numbers, dividend };
}

/** The option written as type, S, K, T, r, σ, [q]; terms that cannot be priced #NUM!. */
function optionArg(args: string[], context: FunctionContext): Read<OptionTerms> {
  const type = wordArg(args, context, 0, OPTION_TYPES, "call");
  if (isSpreadsheetErrorValue(type)) return type;
  const read = numbersWithDividend(args, context, TERM_PLACES);
  if (isSpreadsheetErrorValue(read)) return read;
  const [spot = 0, strike = 0, years = 0, rate = 0, vol = 0] = read.numbers;
  const option = { type, spot, strike, years, rate, vol, dividend: read.dividend };
  return isPriceable(option) ? option : NUM_ERROR;
}

// BLACKSCHOLES(type, S, K, T, r, σ, [q], [output])
const blackScholesHandler: FunctionHandler = (args, context) => {
  const option = optionArg(args, context);
  if (isSpreadsheetErrorValue(option)) return option;
  const output = wordArg(args, context, OPTION_AT, OPTION_OUTPUTS, "price");
  return isSpreadsheetErrorValue(output) ? output : finiteOrNum(blackScholes(option, output));
};

// IMPLIEDVOL(type, price, S, K, T, r, [q]): the terms after the price, with no volatility.
const impliedVolHandler: FunctionHandler = (args, context) => {
  const type = wordArg(args, context, 0, OPTION_TYPES, "call");
  if (isSpreadsheetErrorValue(type)) return type;
  const read = numbersWithDividend(args, context, TERM_PLACES);
  if (isSpreadsheetErrorValue(read)) return read;
  const [price = 0, spot = 0, strike = 0, years = 0, rate = 0] = read.numbers;
  return impliedVolatility({ type, spot, strike, years, rate, dividend: read.dividend }, price);
};

// BINOMIAL.OPTION(type, S, K, T, r, σ, [q], [steps], [exercise])
const binomialHandler: FunctionHandler = (args, context) => {
  const option = optionArg(args, context);
  if (isSpreadsheetErrorValue(option)) return option;
  const steps = optionalNumberArg(args, context, STEPS_AT, DEFAULT_STEPS);
  if (isSpreadsheetErrorValue(steps)) return steps;
  const exercise = wordArg(args, context, EXERCISE_AT, OPTION_EXERCISES, "american");
  return isSpreadsheetErrorValue(exercise) ? exercise : binomialOptionPrice(option, steps, exercise);
};

const TERMS = 'type "call" or "put", spot S, strike K, years to expiry T, risk-free rate r and dividend yield q (default 0) continuously compounded';
const REFUSALS = "S, K, T or σ at or below 0 is #NUM!";

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "BLACKSCHOLES",
    handler: blackScholesHandler,
    minArgs: 6,
    maxArgs: 8,
    description: `Black-Scholes-Merton value of a European option as QuantLib's AnalyticEuropeanEngine: ${TERMS}, volatility σ; output "price" (default), "delta", "gamma", "vega" (per unit of σ), "theta" (per year) or "rho" (per unit of r); ${REFUSALS} (not an Excel function)`,
    examples: ['BLACKSCHOLES("call", 100, 105, 0.5, 0.03, 0.2, 0, "delta")', 'BLACKSCHOLES("put", B2, C2, D2, 0.04, 0.25)'],
  },
  {
    name: "IMPLIEDVOL",
    handler: impliedVolHandler,
    minArgs: 6,
    maxArgs: 7,
    description: `The volatility at which BLACKSCHOLES gives a European option's price, by Brent's method as QuantLib's impliedVolatility: ${TERMS}; a price outside the no-arbitrage bounds, or ${REFUSALS.replace(" or σ", "")} (not an Excel function)`,
    examples: ['IMPLIEDVOL("put", 4.2, 100, 105, 0.5, 0.03, 0)'],
  },
  {
    name: "BINOMIAL.OPTION",
    handler: binomialHandler,
    minArgs: 6,
    maxArgs: 9,
    description: `Price on QuantLib's Cox-Ross-Rubinstein tree (BinomialVanillaEngine "crr"): ${TERMS}, volatility σ, steps (default ${DEFAULT_STEPS}, a whole number from ${MIN_TREE_STEPS} to ${MAX_TREE_STEPS}) and exercise "american" (default) or "european"; ${REFUSALS}, as is a tree too coarse for the drift (not an Excel function)`,
    examples: ['BINOMIAL.OPTION("put", 100, 105, 1, 0.05, 0.25)', 'BINOMIAL.OPTION("call", 100, 95, 0.5, 0.03, 0.3, 0.06, 500)'],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Financial" }));
