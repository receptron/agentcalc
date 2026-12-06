/**
 * VDB as Microsoft's page defines it: declining balance between two periods, which may be
 * fractional, switching to straight line when that is larger unless told not to. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

type Answer = number | SpreadsheetError;

export interface VdbArguments {
  cost: number;
  salvage: number;
  life: number;
  start: number;
  end: number;
  factor: number;
  noSwitch: boolean;
}

/** One period's declining-balance depreciation, the book value never going below salvage. */
function decliningPeriod(cost: number, salvage: number, life: number, period: number, factor: number): number {
  const rate = Math.min(factor / life, 1);
  const before = rate === 1 ? (period === 1 ? cost : 0) : cost * (1 - rate) ** (period - 1);
  const after = cost * (1 - rate) ** period;
  return Math.max(0, after < salvage ? before - salvage : before - after);
}

interface Schedule {
  total: number;
  /** What is left to depreciate while the schedule is still declining. */
  left: number;
  /** The straight-line amount each period once the schedule has switched. */
  straightLine: number | null;
}

interface Plan {
  cost: number;
  salvage: number;
  life: number;
  remaining: number;
  factor: number;
}

/** One more period of the schedule: declining balance until the straight line over what is left
 *  is larger, then that straight line for every period after. */
function nextPeriod(state: Schedule, plan: Plan, current: number): Schedule & { term: number } {
  if (state.straightLine !== null) return { ...state, term: state.straightLine };
  const declining = decliningPeriod(plan.cost, plan.salvage, plan.life, current, plan.factor);
  const straight = state.left / (plan.remaining - current + 1);
  if (straight > declining) return { ...state, straightLine: straight, term: straight };
  return { ...state, left: state.left - declining, term: declining };
}

/** Depreciation of `plan.cost` over its first `period` periods, the last one in part: the rate is
 *  set by `plan.life`, the straight line spreads over `plan.remaining` periods. */
function switchedDepreciation(plan: Plan, period: number): number {
  const lastPeriod = Math.ceil(period);
  const start: Schedule = { total: 0, left: plan.cost - plan.salvage, straightLine: null };
  return Array.from({ length: lastPeriod }, (_, index) => index + 1).reduce((state, current) => {
    const { term, ...next } = nextPeriod(state, plan, current);
    const share = current === lastPeriod ? period + 1 - lastPeriod : 1;
    return { ...next, total: state.total + term * share };
  }, start).total;
}

/** VDB without the switch: each period's declining balance, the first and last ones in part. */
function unswitched({ cost, salvage, life, start, end, factor }: VdbArguments): number {
  const first = Math.floor(start);
  const last = Math.ceil(end);
  return Array.from({ length: last - first }, (_, index) => first + index + 1).reduce((total, period) => {
    const term = decliningPeriod(cost, salvage, life, period, factor);
    if (period === first + 1) return total + term * (Math.min(end, first + 1) - start);
    return total + (period === last ? term * (end + 1 - last) : term);
  }, 0);
}

/** A fractional start in the second half of the life, with a factor above 1, is moved back to the
 *  half and the span with it, and the straight line spread over one more period. This is the
 *  original OpenOffice rule that Excel, Gnumeric and Google Sheets share; LibreOffice changed it in
 *  5.3, and its answers differ from Excel's for a fractional period with the switch (LibreOffice
 *  bug 101204). It is why VDB with the switch does not add up over fractional spans in Excel. */
function shiftedSpan({ life, start, end, factor }: VdbArguments): { start: number; end: number; lineLife: number } {
  const half = life / 2;
  if (Number.isInteger(start) || factor <= 1 || start < half) return { start, end, lineLife: life };
  return { start: half, end: end - (start - half), lineLife: life + 1 };
}

/** VDB with the switch: the schedule's depreciation up to start is spent, and the schedule over
 *  what is left then runs for end − start periods, its last one in part. */
function switched(args: VdbArguments): number {
  const { cost, salvage, life, factor } = args;
  const { start, end, lineLife } = shiftedSpan(args);
  const spent = switchedDepreciation({ cost, salvage, life, remaining: lineLife, factor }, start);
  return switchedDepreciation({ cost: cost - spent, salvage, life, remaining: life - start, factor }, end - start);
}

// Microsoft's page asks for positive arguments; Excel also takes a cost of 0, a salvage above the
// cost, and a factor of 0 (straight line from the start).
const isOutOfRange = ({ cost, salvage, life, start, end, factor }: VdbArguments): boolean =>
  cost < 0 || salvage < 0 || life <= 0 || start < 0 || end < start || end > life || factor < 0;

/** VDB with a salvage above the cost, as Excel's schedule answers it: the first period's charge is
 *  everything left to depreciate (a negative amount), each one after it nothing; without the switch
 *  no period charges anything. */
function aboveCost({ cost, salvage, start, end, noSwitch }: VdbArguments): number {
  if (noSwitch || start >= 1) return 0;
  return Math.min(end - start, 1) * (cost - salvage);
}

/** VDB, or #NUM! for the arguments Excel refuses. */
export function variableDecliningBalance(args: VdbArguments): Answer {
  if (isOutOfRange(args)) return NUM_ERROR;
  if (args.salvage > args.cost) return aboveCost(args);
  return args.noSwitch ? unswitched(args) : switched(args);
}
