/**
 * Black-Scholes-Merton prices and Greeks of a European option with a continuous dividend yield, as
 * QuantLib's AnalyticEuropeanEngine reports them (theta per year, vega per unit of volatility, rho per
 * unit of rate), and the implied volatility that reprices a quoted price, found by Brent's method.
 */

import { brentRoot } from "./brent-math";
import { normalCdf, normalDensity } from "./distribution-math";
import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";

export const OPTION_TYPES = ["call", "put"] as const;
type OptionType = (typeof OPTION_TYPES)[number];
export const OPTION_OUTPUTS = ["price", "delta", "gamma", "vega", "theta", "rho"] as const;
export type OptionOutput = (typeof OPTION_OUTPUTS)[number];

/** A vanilla option on a spot with a continuous dividend yield, its time to expiry in years. */
export interface OptionTerms {
  type: OptionType;
  spot: number;
  strike: number;
  years: number;
  rate: number;
  dividend: number;
  vol: number;
}

// The volatility range IMPLIEDVOL searches: wide enough that a price inside the no-arbitrage bounds is reached.
const MIN_IMPLIED_VOL = 1e-8;
const MAX_IMPLIED_VOL = 100;

/** Positive spot, strike, time and volatility, every term finite. */
export const isPriceable = ({ spot, strike, years, rate, dividend, vol }: OptionTerms): boolean =>
  [spot, strike, years, rate, dividend, vol].every(Number.isFinite) && spot > 0 && strike > 0 && years > 0 && vol > 0;

/** What every output shares: d1 and d2, the two discount factors and the type's sign. */
interface BlackState {
  d1: number;
  d2: number;
  sign: number;
  rateDiscount: number;
  dividendDiscount: number;
}

function blackState({ type, spot, strike, years, rate, dividend, vol }: OptionTerms): BlackState {
  const deviation = vol * Math.sqrt(years);
  const d1 = (Math.log(spot / strike) + (rate - dividend) * years) / deviation + deviation / 2;
  return { d1, d2: d1 - deviation, sign: type === "call" ? 1 : -1, rateDiscount: Math.exp(-rate * years), dividendDiscount: Math.exp(-dividend * years) };
}

/** The output asked for, from the terms of a priceable option. */
export function blackScholes(terms: OptionTerms, output: OptionOutput): number {
  const { d1, d2, sign, rateDiscount, dividendDiscount } = blackState(terms);
  const { spot, strike, years, rate, dividend, vol } = terms;
  const spotLeg = spot * dividendDiscount * normalCdf(sign * d1);
  const strikeLeg = strike * rateDiscount * normalCdf(sign * d2);
  const density = spot * dividendDiscount * normalDensity(d1);
  const outputs: Record<OptionOutput, () => number> = {
    price: () => sign * (spotLeg - strikeLeg),
    delta: () => sign * dividendDiscount * normalCdf(sign * d1),
    gamma: () => density / (spot * spot * vol * Math.sqrt(years)),
    vega: () => density * Math.sqrt(years),
    theta: () => (-density * vol) / (2 * Math.sqrt(years)) - sign * rate * strikeLeg + sign * dividend * spotLeg,
    rho: () => sign * years * strikeLeg,
  };
  return outputs[output]();
}

/** The no-arbitrage bounds a European price lies strictly within (above the lower one, below the upper one). */
function priceBounds(terms: OptionTerms): { lower: number; upper: number } {
  const { dividendDiscount, rateDiscount } = blackState({ ...terms, vol: 1 });
  const forwardSpot = terms.spot * dividendDiscount;
  const discountedStrike = terms.strike * rateDiscount;
  const call = terms.type === "call";
  return { lower: Math.max(call ? forwardSpot - discountedStrike : discountedStrike - forwardSpot, 0), upper: call ? forwardSpot : discountedStrike };
}

/** The volatility whose price is `price`; a price outside the bounds, or outside the searched range, #NUM!. */
export function impliedVolatility(terms: Omit<OptionTerms, "vol">, price: number): number | SpreadsheetError {
  const probe: OptionTerms = { ...terms, vol: 1 };
  if (!isPriceable(probe) || !Number.isFinite(price)) return NUM_ERROR;
  const { lower, upper } = priceBounds(probe);
  if (price <= lower || price >= upper) return NUM_ERROR;
  return brentRoot((vol) => blackScholes({ ...terms, vol }, "price") - price, MIN_IMPLIED_VOL, MAX_IMPLIED_VOL);
}
