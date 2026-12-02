/**
 * AMORLINC and AMORDEGRC, the French accounting system's depreciation, as Excel answers them and the
 * ExcelFinancialFunctions library encodes it: a first period prorated over the days from purchase
 * to its end, then the rate on cost (AMORLINC) or, with a coefficient for the asset's life, on what
 * is left (AMORDEGRC, rounded to a whole number). Pure: dates are whole-day serials already checked.
 */

import { ACTUAL_365, ACTUAL_ACTUAL, daysBetween, serialOf } from "./bondDayCount";
import { dayOf, isLeapYear } from "./dayCount";
import { roundTo } from "./math-ops";

const FEBRUARY = 2;
const LEAP_DAY = 29;
const DAYS_PER_YEAR_360 = 360;
const DAYS_PER_YEAR_365 = 365;
const DAYS_PER_LEAP_YEAR = 366;
const EXCEL_ROUNDING_DIGITS = 13;
const HALVING_PERIODS_LEFT = 2;
const HALF = 0.5;

export interface Asset {
  cost: number;
  purchased: number;
  firstPeriodEnd: number;
  salvage: number;
  period: number;
  rate: number;
  basis: number;
}

/** The year the first period is prorated over: the purchase year's days on actual/actual. */
function yearDays(purchased: number, basis: number): number {
  if (basis === ACTUAL_ACTUAL) return isLeapYear(dayOf(purchased).year) ? DAYS_PER_LEAP_YEAR : DAYS_PER_YEAR_365;
  return basis === ACTUAL_365 ? DAYS_PER_YEAR_365 : DAYS_PER_YEAR_360;
}

/** On actual/actual and actual/365, 29 February counts as the 28th. */
function withoutLeapDay(serial: number, basis: number): number {
  const date = dayOf(serial);
  const counted = (basis === ACTUAL_ACTUAL || basis === ACTUAL_365) && date.month === FEBRUARY && date.day === LEAP_DAY;
  return counted ? serialOf({ ...date, day: LEAP_DAY - 1 }) : serial;
}

/** The first period's depreciation at `rate`, at most cost less salvage, and the life it leaves:
 *  one period longer unless purchase and the first period's end are the same day. */
function firstPeriod(asset: Asset, rate: number, life: number): { amount: number; life: number } {
  const days = daysBetween(withoutLeapDay(asset.purchased, asset.basis), withoutLeapDay(asset.firstPeriodEnd, asset.basis), asset.basis);
  const prorated = (days / yearDays(asset.purchased, asset.basis)) * rate * asset.cost;
  const amount = prorated === 0 ? asset.cost * rate : prorated;
  return { amount: Math.min(amount, asset.cost - asset.salvage), life: prorated === 0 ? life : life + 1 };
}

/** Excel's whole-number rounding of a depreciation: half away from zero, after 13 digits. */
const wholeAmount = (value: number): number => roundTo(roundTo(value, EXCEL_ROUNDING_DIGITS), 0);

/** Whether `asset` depreciates nothing in its period: cost is salvage, the rate is 0, or the period is past the life. */
const nothingLeft = (asset: Asset, life: number): boolean => asset.cost === asset.salvage || asset.rate === 0 || asset.period > life;

/** AMORLINC: the depreciation for `asset.period`. Each whole period after the first takes the rate
 *  on cost until what is left falls short, then what is left, then nothing; a period below 1
 *  takes the rate on cost. */
export function linearDepreciation(asset: Asset): number {
  const life = Math.ceil(1 / asset.rate);
  if (nothingLeft(asset, life)) return 0;
  const first = firstPeriod(asset, asset.rate, life).amount;
  if (asset.period === 0) return first;
  const perPeriod = asset.rate * asset.cost;
  const available = asset.cost - asset.salvage - first;
  const steps = Math.floor(asset.period);
  const fullPeriods = Math.floor(available / perPeriod);
  if (steps <= fullPeriods) return perPeriod;
  return steps === fullPeriods + 1 ? Math.max(0, available - fullPeriods * perPeriod) : 0;
}

/** AMORDEGRC's coefficients by asset life in whole years, from Microsoft's table; 1 below it. */
const LIFE_COEFFICIENTS = [
  { shortest: 3, longest: 4, coefficient: 1.5 },
  { shortest: 5, longest: 6, coefficient: 2 },
  { shortest: 7, longest: Infinity, coefficient: 2.5 },
];

const lifeCoefficient = (life: number): number => LIFE_COEFFICIENTS.find(({ shortest, longest }) => life >= shortest && life <= longest)?.coefficient ?? 1;

/** AMORDEGRC's schedule after the first period: the rate on what is left, half of it two periods
 *  before the life ends, the rest in the next, then nothing. */
export interface DecliningSchedule {
  rate: number;
  life: number;
  remaining: number;
  salvage: number;
}

/** The whole periods past which the schedule is taken in closed form rather than step by step,
 *  so a tiny rate cannot make the steps run for ever. */
const STEP_LIMIT = 100000;

/** The schedule's depreciation at whole period `steps`, step by step as Excel does. */
export function steppedDeclining(schedule: DecliningSchedule, steps: number): number {
  const state = { counted: 1, amount: 0, rate: schedule.rate, remaining: schedule.remaining };
  while (state.counted <= steps) {
    if (state.remaining < schedule.salvage) return 0;
    state.counted += 1;
    const halving = schedule.life - state.counted === HALVING_PERIODS_LEFT;
    state.amount = halving ? state.remaining * HALF : state.rate * state.remaining;
    state.rate = halving ? 1 : state.rate;
    state.remaining -= state.amount;
  }
  return state.amount;
}

/** The same depreciation in closed form, the step halving what is left being period life − 3. */
export function closedDeclining(schedule: DecliningSchedule, steps: number): number {
  const halvingStep = schedule.life - HALVING_PERIODS_LEFT - 1;
  const declined = Math.min(steps, halvingStep) - 1;
  const before = schedule.remaining * (1 - schedule.rate) ** Math.max(0, declined);
  if (before < schedule.salvage) return 0;
  if (steps < halvingStep) return schedule.rate * before;
  if (steps === halvingStep) return before * HALF;
  return steps === halvingStep + 1 && before * HALF >= schedule.salvage ? before * HALF : 0;
}

/** AMORDEGRC: the depreciation for `asset.period`, a whole number. */
export function decliningDepreciation(asset: Asset): number {
  const wholeLife = Math.ceil(1 / asset.rate);
  if (nothingLeft(asset, wholeLife)) return 0;
  const rate = asset.rate * lifeCoefficient(wholeLife);
  const first = firstPeriod(asset, rate, wholeLife);
  const firstAmount = wholeAmount(first.amount);
  if (asset.period === 0) return firstAmount;
  const schedule = { rate, life: first.life, remaining: asset.cost - firstAmount, salvage: asset.salvage };
  const steps = Math.floor(asset.period);
  return wholeAmount(steps > STEP_LIMIT ? closedDeclining(schedule, steps) : steppedDeclining(schedule, steps));
}
