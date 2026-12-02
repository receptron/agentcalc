/**
 * PRICE, YIELD, DURATION, MDURATION, the securities paying at maturity or at a discount, and the
 * Treasury bills, as Microsoft's pages define them, with the day counts of bondDayCount.ts. Where a
 * page leaves a choice open, Excel's as the ExcelFinancialFunctions library encodes it: the days to
 * the next coupon are the period's days less those before settlement. Pure: dates are whole-day
 * serials already checked, and each function answers a number or the error Excel answers.
 */

import { ACTUAL_360, couponDays, couponPeriod, daysBeforeSettlement, daysBetween, daysInYear } from "./bondDayCount";
import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

type Answer = number | SpreadsheetError;

const PAR = 100;
const T_BILL_YEAR = 360;
const T_BILL_EQUIVALENT_YEAR = 365;
const T_BILL_LEAP_YEAR = 366;
const T_BILL_HALF_YEAR = 182;

export interface Bond {
  settlement: number;
  maturity: number;
  frequency: number;
  basis: number;
}

/** What the coupon formulas read: coupons left, days of the period before settlement and in all,
 *  and the days left to the next coupon. */
interface CouponFactors {
  count: number;
  before: number;
  days: number;
  remaining: number;
}

function couponFactors({ settlement, maturity, frequency, basis }: Bond): CouponFactors {
  const period = couponPeriod(settlement, maturity, frequency);
  const before = daysBeforeSettlement(period, settlement, basis);
  const days = couponDays(period, frequency, basis);
  return { count: period.count, before, days, remaining: days - before };
}

/** The sum over coupons k = 1…count of `term(k − 1 + remaining / days)`. */
const overCoupons = (factors: CouponFactors, term: (periods: number) => number): number =>
  Array.from({ length: factors.count }, (_, index) => term(index + factors.remaining / factors.days)).reduce((sum, value) => sum + value, 0);

/** PRICE: the price per 100 of face value at yield `yld`. */
export function bondPrice(bond: Bond, rate: number, yld: number, redemption: number): number {
  const factors = couponFactors(bond);
  const coupon = (PAR * rate) / bond.frequency;
  const accrued = (coupon * factors.before) / factors.days;
  const growth = 1 + yld / bond.frequency;
  if (factors.count === 1) return (redemption + coupon) / (1 + ((factors.remaining / factors.days) * yld) / bond.frequency) - accrued;
  const coupons = overCoupons(factors, (periods) => coupon / growth ** periods);
  return coupons + redemption / growth ** (factors.count - 1 + factors.remaining / factors.days) - accrued;
}

const BISECTION_STEPS = 200;
const YIELD_CEILING = 1e10;

/** The yield at which `price(yield)`, falling as the yield rises, equals `target`; null if none. */
export function solveFalling(price: (yld: number) => number, target: number, floor: number): number | null {
  const bracket = { low: floor, high: 1 };
  while (price(bracket.high) > target && bracket.high < YIELD_CEILING) bracket.high *= 2;
  if (price(bracket.high) > target) return null;
  Array.from({ length: BISECTION_STEPS }).forEach(() => {
    const middle = (bracket.low + bracket.high) / 2;
    if (price(middle) > target) bracket.low = middle;
    else bracket.high = middle;
  });
  return (bracket.low + bracket.high) / 2;
}

/** YIELD: with one coupon left or none, Microsoft's closed form; otherwise the yield PRICE answers `price` at. */
export function bondYield(bond: Bond, rate: number, price: number, redemption: number): Answer {
  const factors = couponFactors(bond);
  if (factors.count <= 1) {
    const paid = redemption / PAR + rate / bond.frequency;
    const cost = price / PAR + ((factors.before / factors.days) * rate) / bond.frequency;
    return ((paid / cost - 1) * bond.frequency * factors.days) / factors.remaining;
  }
  const yld = solveFalling((value) => bondPrice(bond, rate, value, redemption), price, -bond.frequency);
  return yld ?? NUM_ERROR;
}

/** DURATION (Macaulay), or MDURATION when `modified`, in years. */
export function bondDuration(bond: Bond, coupon: number, yld: number, modified: boolean): number {
  const factors = couponFactors(bond);
  const growth = 1 + yld / bond.frequency;
  const payment = (PAR * coupon) / bond.frequency;
  const last = factors.count - 1 + factors.remaining / factors.days;
  const weighted = overCoupons(factors, (periods) => (periods * payment) / growth ** periods) + (last * PAR) / growth ** last;
  const present = overCoupons(factors, (periods) => payment / growth ** periods) + PAR / growth ** last;
  const years = weighted / present / bond.frequency;
  return modified ? years / growth : years;
}

/** The days a security held from `start` to `end` counts, and its year. */
const heldDays = (start: number, end: number, basis: number): { days: number; year: number } => ({
  days: daysBetween(start, end, basis),
  year: daysInYear(start, end, basis),
});

/** PRICEMAT: the price per 100 of a security paying interest at maturity. */
export function maturityPrice(bond: Bond, issue: number, rate: number, yld: number): number {
  const year = daysInYear(issue, bond.settlement, bond.basis);
  const issued = daysBetween(issue, bond.maturity, bond.basis);
  const accrued = daysBetween(issue, bond.settlement, bond.basis);
  return (PAR + (issued / year) * rate * PAR) / (1 + ((issued - accrued) / year) * yld) - (accrued / year) * rate * PAR;
}

/** YIELDMAT: the annual yield of a security paying interest at maturity. */
export function maturityYield(bond: Bond, issue: number, rate: number, price: number): number {
  const year = daysInYear(issue, bond.settlement, bond.basis);
  const issued = daysBetween(issue, bond.maturity, bond.basis);
  const accrued = daysBetween(issue, bond.settlement, bond.basis);
  const cost = price / PAR + (accrued / year) * rate;
  return (((issued / year) * rate + 1 - cost) / cost) * (year / (issued - accrued));
}

/** ACCRINTM: the interest a security paying at maturity has accrued from issue to `maturity`. */
export function interestAtMaturity(issue: number, maturity: number, rate: number, par: number, basis: number): number {
  const held = heldDays(issue, maturity, basis);
  return (par * rate * held.days) / held.year;
}

/** The fraction of a year from settlement to maturity, as the discount functions count it. */
const yearsHeld = (bond: Bond): number => {
  const held = heldDays(bond.settlement, bond.maturity, bond.basis);
  return held.days / held.year;
};

/** DISC: the discount rate. */
export const discountRate = (bond: Bond, price: number, redemption: number): number => (1 - price / redemption) / yearsHeld(bond);

/** INTRATE: the interest rate of a fully invested security. */
export const investedRate = (bond: Bond, investment: number, redemption: number): number => (redemption - investment) / investment / yearsHeld(bond);

/** RECEIVED: the amount received at maturity; #NUM! when the discount takes it all. */
export function receivedAtMaturity(bond: Bond, investment: number, discount: number): Answer {
  const kept = 1 - discount * yearsHeld(bond);
  return kept <= 0 ? NUM_ERROR : investment / kept;
}

/** PRICEDISC: the price per 100 of a discounted security. */
export const discountedPrice = (bond: Bond, discount: number, redemption: number): number => redemption - discount * redemption * yearsHeld(bond);

/** YIELDDISC: the annual yield of a discounted security. */
export const discountedYield = (bond: Bond, price: number, redemption: number): number => (redemption - price) / price / yearsHeld(bond);

/** TBILLPRICE: the price per 100 of a Treasury bill; #NUM! when the discount leaves nothing. */
export function treasuryBillPrice(settlement: number, maturity: number, discount: number): Answer {
  const price = PAR * (1 - (discount * (maturity - settlement)) / T_BILL_YEAR);
  return price <= 0 ? NUM_ERROR : price;
}

/** TBILLYIELD: the yield of a Treasury bill. */
export const treasuryBillYield = (settlement: number, maturity: number, price: number): number =>
  ((PAR - price) / price) * (T_BILL_YEAR / (maturity - settlement));

/** TBILLEQ: the bond-equivalent yield of a Treasury bill. Over half a year, it is the root of the
 *  quadratic a bill paying a half-year coupon solves, as Excel answers; up to it, Microsoft's form. */
export function treasuryBillEquivalent(settlement: number, maturity: number, discount: number): Answer {
  const days = daysBetween(settlement, maturity, ACTUAL_360);
  if (days <= T_BILL_HALF_YEAR) return (T_BILL_EQUIVALENT_YEAR * discount) / (T_BILL_YEAR - discount * days);
  const price = 1 - (discount * days) / T_BILL_YEAR;
  const share = days / (days === T_BILL_LEAP_YEAR ? T_BILL_LEAP_YEAR : T_BILL_EQUIVALENT_YEAR);
  const radicand = share ** 2 - (2 * share - 1) * (1 - 1 / price);
  if (radicand < 0 || 2 * share - 1 === 0) return NUM_ERROR;
  return (2 * (Math.sqrt(radicand) - share)) / (2 * share - 1);
}
