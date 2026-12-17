/**
 * The error laws of SURVREG's accelerated failure time models, log T = μ + σ·W: W the smallest extreme value
 * (Weibull), the standard normal (log-normal) or the standard logistic (log-logistic), as lifelines'
 * WeibullAFTFitter, LogNormalAFTFitter and LogLogisticAFTFitter parametrise them. Each law gives, at a
 * standardised log time u, the log density (an event) or log survival (censored) with its first and second
 * derivatives in u, its median, and how the shape parameter lifelines fits is read from log σ. Pure.
 */

import { logNormalCdf } from "./log-normal-tail-math";
import { erfcx } from "./error-function-extras-math";
import { erfc, expMinusSquare } from "./engineering-math";
import { logistic, softplus } from "./logit-math";

export type Distribution = "weibull" | "lognormal" | "loglogistic";
export const DISTRIBUTIONS: readonly Distribution[] = ["weibull", "lognormal", "loglogistic"];

/** A log density or log survival at u, with its first and second derivatives in u. */
export interface Slopes {
  value: number;
  first: number;
  second: number;
}

/** One law: its terms, its median, and the shape lifelines reports: sign · log σ, named. */
export interface ErrorLaw {
  event: (u: number) => Slopes;
  censored: (u: number) => Slopes;
  median: number;
  shapeSign: number;
  shapeName: string;
}

const LOG_SQRT_2PI = 0.5 * Math.log(2 * Math.PI);
const ROOT_TWO = Math.SQRT2;
// φ(u)/Q(u) = √(2/π)·e^(−x²)/erfc(x), x = u/√2: below this x erfcx(x) can overflow, and erfc(x) ∈ (1, 2) cancels nothing.
const LOWER_TAIL_FROM = -1;
const ROOT_TWO_OVER_PI = Math.sqrt(2 / Math.PI);
// Weibull's ρ and log-logistic's β are 1/σ, so their logarithm is −log σ; log-normal reports log σ itself.
const [INVERSE, DIRECT] = [-1, 1];

/** The smallest extreme value: density e^(u − e^u), survival e^(−e^u). */
const extremeValue: ErrorLaw = {
  event: (u) => ({ value: u - Math.exp(u), first: -Math.expm1(u), second: -Math.exp(u) }),
  censored: (u) => ({ value: -Math.exp(u), first: -Math.exp(u), second: -Math.exp(u) }),
  median: Math.log(Math.LN2),
  shapeSign: INVERSE,
  shapeName: "log(rho)",
};

/** The standard normal; the survival's slopes through the Mills ratio φ/Q, which stays finite where Q underflows. */
const normal: ErrorLaw = {
  event: (u) => ({ value: -0.5 * u * u - LOG_SQRT_2PI, first: -u, second: -1 }),
  censored: (u) => {
    const x = u / ROOT_TWO;
    const mills = x < LOWER_TAIL_FROM ? (ROOT_TWO_OVER_PI * expMinusSquare(-x)) / erfc(x) : ROOT_TWO_OVER_PI / erfcx(x);
    return { value: logNormalCdf(-u), first: -mills, second: -mills * (mills - u) };
  },
  median: 0,
  shapeSign: DIRECT,
  shapeName: "log(sigma)",
};

/** The standard logistic: density e^u/(1 + e^u)², survival 1/(1 + e^u). */
const logisticLaw: ErrorLaw = {
  event: (u) => ({ value: u - 2 * softplus(u), first: -Math.tanh(u / 2), second: -2 * logistic(u) * logistic(-u) }),
  censored: (u) => ({ value: -softplus(u), first: -logistic(u), second: -logistic(u) * logistic(-u) }),
  median: 0,
  shapeSign: INVERSE,
  shapeName: "log(beta)",
};

export const ERROR_LAWS: Record<Distribution, ErrorLaw> = { weibull: extremeValue, lognormal: normal, loglogistic: logisticLaw };
