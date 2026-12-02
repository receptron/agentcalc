/**
 * The bond and security functions. The rules live in bondDayCount.ts, bondMath.ts and
 * accruedInterest.ts; this file reads the arguments and answers the errors Microsoft's pages give:
 * a date that is no date #VALUE!, settlement on or after maturity, a frequency other than 1, 2 or 4
 * or a basis outside 0–4 #NUM!, and each function's own range checks #NUM!. Dates, frequency and
 * basis are truncated.
 */

import { accruedInterest } from "../accruedInterest";
import { couponDays, couponPeriod, daysBeforeSettlement, daysToNextCoupon, yearAfter } from "../bondDayCount";
import { isExcelDate } from "../dayCount";
import {
  bondDuration,
  bondPrice,
  bondYield,
  discountedPrice,
  discountedYield,
  discountRate,
  interestAtMaturity,
  investedRate,
  maturityPrice,
  maturityYield,
  receivedAtMaturity,
  treasuryBillEquivalent,
  treasuryBillPrice,
  treasuryBillYield,
  type Bond,
} from "../bondMath";
import { functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { dateTimeArgument, readingNow } from "../timeText";
import { booleanArg, numberArg } from "./distribution-args";

type Answer = number | SpreadsheetError;
type Values = number[];

const FREQUENCIES = new Set([1, 2, 4]);
const LAST_BASIS = 4;
const DEFAULT_PAR = 1000;
const CALC_METHOD_INDEX = 7;

/** How an argument is read: a date, a number, the frequency, an optional basis (0 when left out),
 *  or ACCRINT's par (1000 when left out). */
type Reading = "date" | "number" | "frequency" | "basis" | "par";

const isLeftOut = (args: string[], index: number): boolean => (args[index]?.trim() ?? "") === "";

function readDate(args: string[], context: FunctionContext, index: number): Answer {
  const serial = dateTimeArgument(context.evaluateFormula(requiredArg(context, args, index)), readingNow(context.preferDDMMYYYY));
  if (isSpreadsheetErrorValue(serial)) return serial;
  return isExcelDate(serial) ? Math.floor(serial) : VALUE_ERROR;
}

function readWhole(args: string[], context: FunctionContext, index: number, accepts: (value: number) => boolean): Answer {
  const value = numberArg(args, context, index);
  if (isSpreadsheetErrorValue(value)) return value;
  return accepts(Math.trunc(value)) ? Math.trunc(value) : NUM_ERROR;
}

function readOne(args: string[], context: FunctionContext, index: number, reading: Reading): Answer {
  if (reading === "date") return readDate(args, context, index);
  if (reading === "frequency") return readWhole(args, context, index, (value) => FREQUENCIES.has(value));
  if (reading === "basis") return isLeftOut(args, index) ? 0 : readWhole(args, context, index, (value) => value >= 0 && value <= LAST_BASIS);
  if (reading === "par" && isLeftOut(args, index)) return DEFAULT_PAR;
  return numberArg(args, context, index);
}

/** Every argument read in order, or the first error among them (the rest then left unread). */
function readAll(args: string[], context: FunctionContext, readings: readonly Reading[]): Values | SpreadsheetError {
  return readings.reduce<Values | SpreadsheetError>((read, reading, index) => {
    if (isSpreadsheetErrorValue(read)) return read;
    const value = readOne(args, context, index, reading);
    if (isSpreadsheetErrorValue(value)) return value;
    read.push(value);
    return read;
  }, []);
}

/** A handler reading `readings`, then answering `rule` of the values. */
const valuesHandler =
  (readings: readonly Reading[], rule: (values: Values, args: string[], context: FunctionContext) => Answer): FunctionHandler =>
  (args, context) => {
    const values = readAll(args, context, readings);
    return isSpreadsheetErrorValue(values) ? values : rule(values, args, context);
  };

/** `rule` when settlement is before maturity and `holds`, else #NUM!. */
const checked = (bond: Bond, holds: boolean, rule: () => Answer): Answer => (bond.settlement < bond.maturity && holds ? rule() : NUM_ERROR);

/** A coupon-date function: settlement, maturity, frequency, [basis]. */
const couponHandler = (rule: (bond: Bond) => number): FunctionHandler =>
  valuesHandler(["date", "date", "frequency", "basis"], ([settlement = 0, maturity = 0, frequency = 1, basis = 0]) => {
    const bond = { settlement, maturity, frequency, basis };
    return checked(bond, true, () => rule(bond));
  });

const periodOf = (bond: Bond) => couponPeriod(bond.settlement, bond.maturity, bond.frequency);

/** settlement, maturity, two numbers both above 0, [basis]: the discount functions. */
const discountHandler = (rule: (bond: Bond, first: number, second: number) => Answer): FunctionHandler =>
  valuesHandler(["date", "date", "number", "number", "basis"], ([settlement = 0, maturity = 0, first = 0, second = 0, basis = 0]) => {
    const bond = { settlement, maturity, frequency: 1, basis };
    return checked(bond, first > 0 && second > 0, () => rule(bond, first, second));
  });

/** PRICE: settlement, maturity, rate, yld, redemption, frequency, [basis]. */
const priceHandler = valuesHandler(
  ["date", "date", "number", "number", "number", "frequency", "basis"],
  ([settlement = 0, maturity = 0, rate = 0, yld = 0, redemption = 0, frequency = 1, basis = 0]) => {
    const bond = { settlement, maturity, frequency, basis };
    return checked(bond, rate >= 0 && yld >= 0 && redemption > 0, () => bondPrice(bond, rate, yld, redemption));
  },
);

/** YIELD: settlement, maturity, rate, pr, redemption, frequency, [basis]. */
const yieldHandler = valuesHandler(
  ["date", "date", "number", "number", "number", "frequency", "basis"],
  ([settlement = 0, maturity = 0, rate = 0, price = 0, redemption = 0, frequency = 1, basis = 0]) => {
    const bond = { settlement, maturity, frequency, basis };
    return checked(bond, rate >= 0 && price > 0 && redemption > 0, () => bondYield(bond, rate, price, redemption));
  },
);

/** DURATION and MDURATION: settlement, maturity, coupon, yld, frequency, [basis]. */
const durationHandler = (modified: boolean): FunctionHandler =>
  valuesHandler(["date", "date", "number", "number", "frequency", "basis"], ([settlement = 0, maturity = 0, coupon = 0, yld = 0, frequency = 1, basis = 0]) => {
    const bond = { settlement, maturity, frequency, basis };
    return checked(bond, coupon >= 0 && yld >= 0, () => bondDuration(bond, coupon, yld, modified));
  });

/** PRICEMAT and YIELDMAT: settlement, maturity, issue, rate, yld or pr, [basis]. */
const maturityHandler = (
  accepts: (rate: number, value: number) => boolean,
  rule: (bond: Bond, issue: number, rate: number, value: number) => number,
): FunctionHandler =>
  valuesHandler(["date", "date", "date", "number", "number", "basis"], ([settlement = 0, maturity = 0, issue = 0, rate = 0, value = 0, basis = 0]) => {
    const bond = { settlement, maturity, frequency: 1, basis };
    return checked(bond, accepts(rate, value), () => rule(bond, issue, rate, value));
  });

/** The Treasury bill functions: settlement before maturity, at most a year on, and a value above 0. */
const treasuryHandler = (rule: (settlement: number, maturity: number, value: number) => Answer): FunctionHandler =>
  valuesHandler(["date", "date", "number"], ([settlement = 0, maturity = 0, value = 0]) =>
    settlement < maturity && maturity <= yearAfter(settlement) && value > 0 ? rule(settlement, maturity, value) : NUM_ERROR,
  );

/** ACCRINTM: issue, settlement, rate, par, [basis]. */
const interestAtMaturityHandler = valuesHandler(["date", "date", "number", "number", "basis"], ([issue = 0, settlement = 0, rate = 0, par = 0, basis = 0]) =>
  issue < settlement && rate > 0 && par > 0 ? interestAtMaturity(issue, settlement, rate, par, basis) : NUM_ERROR,
);

/** ACCRINT's calc_method: TRUE when left out or written empty. */
function fromIssueArg(args: string[], context: FunctionContext): boolean | SpreadsheetError {
  return isLeftOut(args, CALC_METHOD_INDEX) ? true : booleanArg(args, context, CALC_METHOD_INDEX);
}

/** ACCRINT: issue, first_interest, settlement, rate, par, frequency, [basis], [calc_method]. */
const accruedInterestHandler = valuesHandler(
  ["date", "date", "date", "number", "par", "frequency", "basis"],
  ([issue = 0, firstInterest = 0, settlement = 0, rate = 0, par = 0, frequency = 1, basis = 0], args, context) => {
    const fromIssue = fromIssueArg(args, context);
    if (isSpreadsheetErrorValue(fromIssue)) return fromIssue;
    if (issue >= settlement || rate <= 0 || par <= 0) return NUM_ERROR;
    return accruedInterest({ issue, firstInterest, settlement, rate, par, frequency, basis, fromIssue });
  },
);

const COUPON_EXAMPLE = "(DATE(2011,1,25), DATE(2011,11,15), 2, 1)";

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "COUPDAYBS",
    handler: couponHandler((bond) => daysBeforeSettlement(periodOf(bond), bond.settlement, bond.basis)),
    minArgs: 3,
    maxArgs: 4,
    description: "Returns the days from the start of the coupon period to the settlement date",
    examples: [`COUPDAYBS${COUPON_EXAMPLE}`],
  },
  {
    name: "COUPDAYS",
    handler: couponHandler((bond) => couponDays(periodOf(bond), bond.frequency, bond.basis)),
    minArgs: 3,
    maxArgs: 4,
    description: "Returns the days in the coupon period that holds the settlement date",
    examples: [`COUPDAYS${COUPON_EXAMPLE}`],
  },
  {
    name: "COUPDAYSNC",
    handler: couponHandler((bond) => daysToNextCoupon(periodOf(bond), bond.settlement, bond.basis)),
    minArgs: 3,
    maxArgs: 4,
    description: "Returns the days from the settlement date to the next coupon date",
    examples: [`COUPDAYSNC${COUPON_EXAMPLE}`],
  },
  {
    name: "COUPNCD",
    handler: couponHandler((bond) => periodOf(bond).next),
    minArgs: 3,
    maxArgs: 4,
    description: "Returns the next coupon date after the settlement date",
    examples: [`COUPNCD${COUPON_EXAMPLE}`],
  },
  {
    name: "COUPNUM",
    handler: couponHandler((bond) => periodOf(bond).count),
    minArgs: 3,
    maxArgs: 4,
    description: "Returns the number of coupons payable between the settlement date and maturity",
    examples: [`COUPNUM${COUPON_EXAMPLE}`],
  },
  {
    name: "COUPPCD",
    handler: couponHandler((bond) => periodOf(bond).previous),
    minArgs: 3,
    maxArgs: 4,
    description: "Returns the coupon date on or before the settlement date",
    examples: [`COUPPCD${COUPON_EXAMPLE}`],
  },
  {
    name: "PRICE",
    handler: priceHandler,
    minArgs: 6,
    maxArgs: 7,
    description: "Returns the price per 100 face value of a security paying periodic interest",
    examples: ["PRICE(DATE(2008,2,15), DATE(2017,11,15), 5.75%, 6.5%, 100, 2, 0)"],
  },
  {
    name: "YIELD",
    handler: yieldHandler,
    minArgs: 6,
    maxArgs: 7,
    description: "Returns the yield of a security paying periodic interest",
    examples: ["YIELD(DATE(2008,2,15), DATE(2016,11,15), 5.75%, 95.04287, 100, 2, 0)"],
  },
  {
    name: "DURATION",
    handler: durationHandler(false),
    minArgs: 5,
    maxArgs: 6,
    description: "Returns the Macaulay duration of a security paying periodic interest",
    examples: ["DURATION(DATE(2018,7,1), DATE(2048,1,1), 8%, 9%, 2, 1)"],
  },
  {
    name: "MDURATION",
    handler: durationHandler(true),
    minArgs: 5,
    maxArgs: 6,
    description: "Returns the modified Macaulay duration of a security paying periodic interest",
    examples: ["MDURATION(DATE(2008,1,1), DATE(2016,1,1), 8%, 9%, 2, 1)"],
  },
  {
    name: "DISC",
    handler: discountHandler(discountRate),
    minArgs: 4,
    maxArgs: 5,
    description: "Returns the discount rate of a security",
    examples: ["DISC(DATE(2018,7,1), DATE(2048,1,1), 97.975, 100, 1)"],
  },
  {
    name: "INTRATE",
    handler: discountHandler(investedRate),
    minArgs: 4,
    maxArgs: 5,
    description: "Returns the interest rate of a fully invested security",
    examples: ["INTRATE(DATE(2008,2,15), DATE(2008,5,15), 1000000, 1014420, 2)"],
  },
  {
    name: "RECEIVED",
    handler: discountHandler(receivedAtMaturity),
    minArgs: 4,
    maxArgs: 5,
    description: "Returns the amount received at maturity for a fully invested security",
    examples: ["RECEIVED(DATE(2008,2,15), DATE(2008,5,15), 1000000, 5.75%, 2)"],
  },
  {
    name: "PRICEDISC",
    handler: discountHandler(discountedPrice),
    minArgs: 4,
    maxArgs: 5,
    description: "Returns the price per 100 face value of a discounted security",
    examples: ["PRICEDISC(DATE(2008,2,16), DATE(2008,3,1), 5.25%, 100, 2)"],
  },
  {
    name: "YIELDDISC",
    handler: discountHandler(discountedYield),
    minArgs: 4,
    maxArgs: 5,
    description: "Returns the annual yield of a discounted security",
    examples: ["YIELDDISC(DATE(2008,2,16), DATE(2008,3,1), 99.795, 100, 2)"],
  },
  {
    name: "PRICEMAT",
    handler: maturityHandler((rate, yld) => rate >= 0 && yld >= 0, maturityPrice),
    minArgs: 5,
    maxArgs: 6,
    description: "Returns the price per 100 face value of a security paying interest at maturity",
    examples: ["PRICEMAT(DATE(2008,2,15), DATE(2008,4,13), DATE(2007,11,11), 6.1%, 6.1%, 0)"],
  },
  {
    name: "YIELDMAT",
    handler: maturityHandler((rate, price) => rate >= 0 && price > 0, maturityYield),
    minArgs: 5,
    maxArgs: 6,
    description: "Returns the annual yield of a security paying interest at maturity",
    examples: ["YIELDMAT(DATE(2008,3,15), DATE(2008,11,3), DATE(2007,11,8), 6.25%, 100.0123, 0)"],
  },
  {
    name: "TBILLEQ",
    handler: treasuryHandler(treasuryBillEquivalent),
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the bond-equivalent yield of a Treasury bill",
    examples: ["TBILLEQ(DATE(2008,3,31), DATE(2008,6,1), 9.14%)"],
  },
  {
    name: "TBILLPRICE",
    handler: treasuryHandler(treasuryBillPrice),
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the price per 100 face value of a Treasury bill",
    examples: ["TBILLPRICE(DATE(2008,3,31), DATE(2008,6,1), 9%)"],
  },
  {
    name: "TBILLYIELD",
    handler: treasuryHandler(treasuryBillYield),
    minArgs: 3,
    maxArgs: 3,
    description: "Returns the yield of a Treasury bill",
    examples: ["TBILLYIELD(DATE(2008,3,31), DATE(2008,6,1), 98.45)"],
  },
  {
    name: "ACCRINTM",
    handler: interestAtMaturityHandler,
    minArgs: 4,
    maxArgs: 5,
    description: "Returns the accrued interest of a security paying interest at maturity",
    examples: ["ACCRINTM(DATE(2008,4,1), DATE(2008,6,15), 10%, 1000, 3)"],
  },
  {
    name: "ACCRINT",
    handler: accruedInterestHandler,
    minArgs: 6,
    maxArgs: 8,
    description: "Returns the accrued interest of a security paying periodic interest",
    examples: ["ACCRINT(DATE(2008,3,1), DATE(2008,8,31), DATE(2008,5,1), 10%, 1000, 2, 0)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Financial" }));
