/**
 * Normal and Student t quantiles for an integrand evaluated hundreds of thousands of times: a closed-form start
 * refined by Halley or Newton steps (the t's until a step settles, with a cap), near full precision at a fraction
 * of the cost of NORM.S.INV's and T.INV's exact rounding. Pure.
 */

import { SMALLEST_NORMAL } from "../decimalText";
import { acklamLowerQuantile, cappedStudentUpperQuantile, halleyStep, normalCdf, studentCdf, studentLogDensity } from "./distribution-math";

/** The z with Φ(z) = p, 0 < p < 1: Acklam's start and one Halley step. */
export function integrandNormalQuantile(p: number): number {
  if (p > 0.5) return -integrandNormalQuantile(1 - p);
  const start = acklamLowerQuantile(p);
  return halleyStep(start, normalCdf(start) - p);
}

// Hill's algorithm 396 (CACM 1970), the constants of its two branches.
const HILL_BRANCH_MARGIN = 0.05;
// Below this ν a central two-tail probability takes the normal branch too (R's qt).
const HILL_HEAVY_DF = 2.1;
// Hill's start is close for ν from 2 up, where a step or two settle; between 1 and 2 it can need more.
const MOST_NEWTON_STEPS = 12;
const SETTLED_STEP = 1e-13;
const CAUCHY_DF = 1;
const TWO_DF = 2;
// Hill's start is for ν from 1 up; below it T.INV's root is solved for.
const HILL_SMALLEST_DF = 1;

/** Hill's coefficients for ν. */
function hillCoefficients(df: number): { a: number; b: number; c: number; d: number } {
  const a = 1 / (df - 0.5);
  const b = 48 / (a * a);
  const c = (((20700 * a) / b - 98) * a - 16) * a + 96.36;
  const d = ((94.5 / (b + c) - 3) / b + 1) * Math.sqrt((a * Math.PI) / 2) * df;
  return { a, b, c, d };
}

/** Hill's |t| with P(|T| > |t|) = twoTail, from an expansion about the normal quantile. */
function hillNormalBranch(twoTail: number, df: number, { a, b, c, d }: ReturnType<typeof hillCoefficients>): number {
  const x = integrandNormalQuantile(twoTail / 2);
  const shifted = df < 5 ? c + 0.3 * (df - 4.5) * (x + 0.6) : c;
  const cc = (((0.05 * d * x - 5) * x - 7) * x - 2) * x + b + shifted;
  const y = x * x;
  const z = (((((0.4 * y + 6.3) * y + 36) * y + 94.5) / cc - y - 3) / b + 1) * x;
  return Math.sqrt(df * Math.expm1(a * z * z));
}

/** Hill's |t| with P(|T| > |t|) = twoTail, ν ≥ 1. */
function hillStart(twoTail: number, df: number): number {
  const coefficients = hillCoefficients(df);
  const { a, d } = coefficients;
  const y = (d * twoTail) ** (2 / df);
  if (y > HILL_BRANCH_MARGIN + a || (df < HILL_HEAVY_DF && twoTail > 0.5)) return hillNormalBranch(twoTail, df, coefficients);
  const series = ((1 / (((df + 6) / (df * y) - 0.089 * d - 0.822) * (df + 2) * 3) + 0.5 / (df + 4)) * y - 1) * ((df + 1) / (df + 2)) + 1 / y;
  return Math.sqrt(df * series);
}

/** One Newton step on ln T(t) = ln q, which keeps its pace far into the lower tail; T/f is taken through logs, so a
 *  density that underflows does not divide by zero. */
function newtonStep(t: number, q: number, df: number): number {
  const logCdf = Math.log(studentCdf(t, df));
  return t - (logCdf - Math.log(q)) * Math.exp(logCdf - studentLogDensity(t, df));
}

/** Newton steps from `start` until a step is below SETTLED_STEP of t, or MOST_NEWTON_STEPS have run. */
function refined(start: number, q: number, df: number): number {
  const state = { t: start, steps: 0, settled: false };
  while (!state.settled && state.steps < MOST_NEWTON_STEPS) {
    const next = newtonStep(state.t, q, df);
    state.settled = !(Math.abs(next - state.t) > SETTLED_STEP * Math.abs(next));
    state.t = next;
    state.steps += 1;
  }
  return state.t;
}

/** T.INV's lower root, stopped at its cap where a heavy tail puts it past the largest double, so it is never NaN;
 *  a subnormal q is read as the smallest normal one, which the capped search needs. */
const solvedLowerQuantile = (q: number, df: number): number => -cappedStudentUpperQuantile(Math.max(q, SMALLEST_NORMAL), df);

/** The t ≤ 0 with P(T ≤ t) = q, 0 < q ≤ ½. */
function lowerQuantile(q: number, df: number): number {
  if (df === CAUCHY_DF) return -1 / Math.tan(Math.PI * q);
  if (df === TWO_DF) return (2 * q - 1) / Math.sqrt(2 * q * (1 - q));
  if (df < HILL_SMALLEST_DF) return solvedLowerQuantile(q, df);
  const magnitude = hillStart(2 * q, df);
  if (!Number.isFinite(magnitude) || magnitude <= 0) return solvedLowerQuantile(q, df);
  return refined(-magnitude, q, df);
}

/** The t with P(T ≤ t) = p, 0 < p < 1: closed forms for ν of 1 and 2, otherwise Hill's start and Newton steps;
 *  for ν below 1, or a start Hill cannot give, T.INV's root, capped. */
export const integrandStudentQuantile = (p: number, df: number): number => (p > 0.5 ? -lowerQuantile(1 - p, df) : lowerQuantile(p, df));
