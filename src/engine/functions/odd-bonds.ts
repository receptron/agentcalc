/**
 * ODDFPRICE, ODDFYIELD, ODDLPRICE and ODDLYIELD. The rules live in oddCouponMath.ts; this file
 * reads the arguments as the bond functions do and answers the errors Microsoft's pages give: the
 * dates out of order (maturity > first_coupon > settlement > issue, or maturity > settlement >
 * last_interest), a rate or yield below 0, or a price or redemption not above 0 is #NUM!, as PRICE
 * and YIELD answer. ODDFPRICE and ODDFYIELD
 * also need first_coupon on the schedule stepped back from maturity, as Excel does.
 */

import { oddFirstPrice, oddFirstYield, oddLastPrice, oddLastYield, onMaturitySchedule, type OddFirstBond, type OddLastBond } from "../oddCouponMath";
import { functionRegistry, type FunctionDefinition, type FunctionHandler } from "../registry";
import { NUM_ERROR } from "../spreadsheet-errors";
import { valuesHandler, type Answer } from "./bondArguments";

const FIRST_READINGS = ["date", "date", "date", "date", "number", "number", "number", "frequency", "basis"] as const;
const LAST_READINGS = ["date", "date", "date", "number", "number", "number", "frequency", "basis"] as const;

const inFirstOrder = (bond: OddFirstBond): boolean =>
  bond.maturity > bond.firstCoupon && bond.firstCoupon > bond.settlement && bond.settlement > bond.issue && onMaturitySchedule(bond);

/** ODDFPRICE and ODDFYIELD: settlement, maturity, issue, first_coupon, rate, yld or pr, redemption, frequency, [basis]. */
const oddFirstHandler = (
  accepts: (rate: number, value: number) => boolean,
  rule: (bond: OddFirstBond, rate: number, value: number, redemption: number) => Answer,
): FunctionHandler =>
  valuesHandler(FIRST_READINGS, ([settlement = 0, maturity = 0, issue = 0, firstCoupon = 0, rate = 0, value = 0, redemption = 0, frequency = 1, basis = 0]) => {
    const bond = { settlement, maturity, issue, firstCoupon, frequency, basis };
    return inFirstOrder(bond) && accepts(rate, value) && redemption > 0 ? rule(bond, rate, value, redemption) : NUM_ERROR;
  });

/** ODDLPRICE and ODDLYIELD: settlement, maturity, last_interest, rate, yld or pr, redemption, frequency, [basis]. */
const oddLastHandler = (
  accepts: (rate: number, value: number) => boolean,
  rule: (bond: OddLastBond, rate: number, value: number, redemption: number) => Answer,
): FunctionHandler =>
  valuesHandler(LAST_READINGS, ([settlement = 0, maturity = 0, lastInterest = 0, rate = 0, value = 0, redemption = 0, frequency = 1, basis = 0]) => {
    const bond = { settlement, maturity, lastInterest, frequency, basis };
    const inOrder = maturity > settlement && settlement > lastInterest;
    return inOrder && accepts(rate, value) && redemption > 0 ? rule(bond, rate, value, redemption) : NUM_ERROR;
  });

const priceAccepts = (rate: number, yld: number): boolean => rate >= 0 && yld >= 0;
const yieldAccepts = (rate: number, price: number): boolean => rate >= 0 && price > 0;

const DEFINITIONS: FunctionDefinition[] = [
  {
    name: "ODDFPRICE",
    handler: oddFirstHandler(priceAccepts, oddFirstPrice),
    minArgs: 8,
    maxArgs: 9,
    description: "Returns the price per 100 face value of a security with an odd first period",
    examples: ["ODDFPRICE(DATE(2008,11,11), DATE(2021,3,1), DATE(2008,10,15), DATE(2009,3,1), 7.85%, 6.25%, 100, 2, 1)"],
  },
  {
    name: "ODDFYIELD",
    handler: oddFirstHandler(yieldAccepts, oddFirstYield),
    minArgs: 8,
    maxArgs: 9,
    description: "Returns the yield of a security with an odd first period",
    examples: ["ODDFYIELD(DATE(2008,11,11), DATE(2021,3,1), DATE(2008,10,15), DATE(2009,3,1), 5.75%, 84.5, 100, 2, 0)"],
  },
  {
    name: "ODDLPRICE",
    handler: oddLastHandler(priceAccepts, oddLastPrice),
    minArgs: 7,
    maxArgs: 8,
    description: "Returns the price per 100 face value of a security with an odd last period",
    examples: ["ODDLPRICE(DATE(2008,2,7), DATE(2008,6,15), DATE(2007,10,15), 3.75%, 4.05%, 100, 2, 0)"],
  },
  {
    name: "ODDLYIELD",
    handler: oddLastHandler(yieldAccepts, oddLastYield),
    minArgs: 7,
    maxArgs: 8,
    description: "Returns the yield of a security with an odd last period",
    examples: ["ODDLYIELD(DATE(2008,4,20), DATE(2008,6,15), DATE(2007,12,24), 3.75%, 99.875, 100, 2, 0)"],
  },
];

DEFINITIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Financial" }));
