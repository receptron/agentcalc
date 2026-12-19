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

/** A log density or log survival at u, with its first and second derivatives in u; firstParts are addends whose exact
 *  sum is the first derivative, kept apart where rounding their sum would lose the smaller to the larger. */
export interface Slopes {
  value: number;
  first: number;
  firstParts: readonly number[];
  second: number;
}

// Past this |u| a first derivative ±1 + tail is summed as its parts: rounded together, the 1 swallows the tail.
const PARTS_FROM = 1;

/** The slopes with the first derivative taken whole. */
const whole = (value: number, first: number, second: number): Slopes => ({ value, first, firstParts: [first], second });

/** The slopes with the first derivative as its parts where apart, else whole. */
const split = (value: number, apart: boolean, first: number, parts: readonly [number, number], second: number): Slopes =>
  apart ? { value, first, firstParts: parts, second } : whole(value, first, second);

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
  event: (u) => split(u - Math.exp(u), Math.abs(u) > PARTS_FROM, -Math.expm1(u), [1, -Math.exp(u)], -Math.exp(u)),
  censored: (u) => whole(-Math.exp(u), -Math.exp(u), -Math.exp(u)),
  median: Math.log(Math.LN2),
  shapeSign: INVERSE,
  shapeName: "log(rho)",
};

/** The standard normal; the survival's slopes through the Mills ratio φ/Q, which stays finite where Q underflows. */
const normal: ErrorLaw = {
  event: (u) => whole(-0.5 * u * u - LOG_SQRT_2PI, -u, -1),
  censored: (u) => {
    const x = u / ROOT_TWO;
    const mills = x < LOWER_TAIL_FROM ? (ROOT_TWO_OVER_PI * expMinusSquare(-x)) / erfc(x) : ROOT_TWO_OVER_PI / erfcx(x);
    return whole(logNormalCdf(-u), -mills, -mills * (mills - u));
  },
  median: 0,
  shapeSign: DIRECT,
  shapeName: "log(sigma)",
};

/** The standard logistic: density e^u/(1 + e^u)², survival 1/(1 + e^u). */
const logisticLaw: ErrorLaw = {
  event: (u) =>
    split(
      u - 2 * softplus(u),
      Math.abs(u) > PARTS_FROM,
      -Math.tanh(u / 2),
      [-Math.sign(u), 2 * Math.sign(u) * logistic(-Math.abs(u))],
      -2 * logistic(u) * logistic(-u),
    ),
  censored: (u) => split(-softplus(u), u > PARTS_FROM, -logistic(u), [-1, logistic(-u)], -logistic(u) * logistic(-u)),
  median: 0,
  shapeSign: INVERSE,
  shapeName: "log(beta)",
};

export const ERROR_LAWS: Record<Distribution, ErrorLaw> = { weibull: extremeValue, lognormal: normal, loglogistic: logisticLaw };
