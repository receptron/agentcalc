/**
 * One explicit Runge-Kutta step of scipy's RK45 or DOP853, its error norm and its dense output, over a
 * derivative function that may fail. Pure: the arithmetic of scipy's rk.py, with no step-size control.
 */

import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { RK45_A, RK45_B, RK45_C, RK45_E, RK45_P } from "./runge-kutta-tableaux";
import { DOP853_A, DOP853_A_EXTRA, DOP853_B, DOP853_C, DOP853_C_EXTRA, DOP853_D, DOP853_E3, DOP853_E5 } from "./runge-kutta-tableaux";
import type { Read } from "./table-args";

// DOP853's weight of its third-order error estimate against the fifth-order one, as scipy blends them.
const THIRD_ORDER_WEIGHT = 0.01;

/** The derivatives at (t, y); null where y or t is no finite number, which rejects the step as scipy's nan does. */
export type Call = (t: number, y: readonly number[]) => Read<number[]> | null;

/** A step's stages: the derivative at each stage, then at the step's end. */
type Stages = number[][];

export interface Stepped {
  y: number[];
  f: number[];
  stages: Stages;
}

/** The state an accepted step leaves for its dense output. */
export interface AcceptedStep extends Stepped {
  tOld: number;
  t: number;
  yOld: number[];
  h: number;
}

export type Interpolant = (t: number) => number[];

export interface Scheme {
  c: readonly number[];
  a: readonly (readonly number[])[];
  b: readonly number[];
  /** The order of the embedded error estimate, which sets the step-size exponent. */
  errorOrder: number;
  errorNorm: (stages: Stages, h: number, scale: readonly number[]) => number;
  dense: (step: AcceptedStep, call: Call) => Read<Interpolant> | null;
}

/** Σⱼ weightⱼ·rowⱼ, component by component. */
export const combined = (rows: readonly (readonly number[])[], weights: readonly number[], size: number): number[] =>
  Array.from({ length: size }, (_, i) => rows.reduce((sum, row, j) => sum + (row[i] ?? 0) * (weights[j] ?? 0), 0));

const added = (y: readonly number[], change: readonly number[], factor: number): number[] => y.map((value, i) => value + factor * (change[i] ?? 0));

/** The root mean square of a vector, scipy's norm. */
const rms = (values: readonly number[]): number => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0)) / Math.sqrt(values.length);

/** The stages of one step of size h from (t, y) with derivative f there, and the new y and its derivative. */
export function rungeKuttaStep(scheme: Scheme, call: Call, t: number, y: readonly number[], f: number[], h: number): Read<Stepped> | null {
  const stages: Stages = [f];
  for (const [s, c] of scheme.c.entries()) {
    if (s === 0) continue;
    const value = call(t + c * h, added(y, combined(stages, scheme.a[s] ?? [], y.length), h));
    if (value === null || isSpreadsheetErrorValue(value)) return value;
    stages.push(value);
  }
  const next = added(y, combined(stages, scheme.b, y.length), h);
  const end = call(t + h, next);
  if (end === null || isSpreadsheetErrorValue(end)) return end;
  return { y: next, f: end, stages: [...stages, end] };
}

const rk45ErrorNorm = (stages: Stages, h: number, scale: readonly number[]): number =>
  rms(combined(stages, RK45_E, scale.length).map((error, i) => (error * h) / (scale[i] ?? 1)));

/** DOP853's error norm, which blends its fifth- and third-order estimates. */
function dop853ErrorNorm(stages: Stages, h: number, scale: readonly number[]): number {
  const squared = (weights: readonly number[]): number =>
    combined(stages, weights, scale.length).reduce((sum, error, i) => sum + (error / (scale[i] ?? 1)) ** 2, 0);
  const [fifth, third] = [squared(DOP853_E5), squared(DOP853_E3)];
  if (fifth === 0 && third === 0) return 0;
  return (Math.abs(h) * fifth) / Math.sqrt((fifth + THIRD_ORDER_WEIGHT * third) * scale.length);
}

/** RK45's quartic interpolant over the step: y_old + h·Σₚ Qₚ·xᵖ⁺¹ with Q = Kᵀ·P. */
function rk45Dense({ stages, tOld, t, yOld }: AcceptedStep): Interpolant {
  const h = t - tOld;
  const q =
    RK45_P[0]?.map((_, power) =>
      combined(
        stages,
        RK45_P.map((row) => row[power] ?? 0),
        yOld.length,
      ),
    ) ?? [];
  return (at) => {
    const x = (at - tOld) / h;
    const powers = q.reduce<number[]>((built) => [...built, (built.at(-1) ?? 1) * x], []);
    return yOld.map((value, i) => value + h * q.reduce((sum, column, power) => sum + (column[i] ?? 0) * (powers[power] ?? 0), 0));
  };
}

/** DOP853's three extra stages, evaluated from the accepted step's stages. */
function extraStages(step: AcceptedStep, call: Call): Read<Stages> | null {
  const stages = [...step.stages];
  for (const [index, c] of DOP853_C_EXTRA.entries()) {
    const value = call(step.tOld + c * step.h, added(step.yOld, combined(stages, DOP853_A_EXTRA[index] ?? [], step.yOld.length), step.h));
    if (value === null || isSpreadsheetErrorValue(value)) return value;
    stages.push(value);
  }
  return stages;
}

/** DOP853's seventh-order interpolant, built from the step's change and the extended stages as scipy builds it. */
function dop853Dense(step: AcceptedStep, call: Call): Read<Interpolant> | null {
  const stages = extraStages(step, call);
  if (stages === null || isSpreadsheetErrorValue(stages)) return stages;
  const { h, yOld, f } = step;
  const fOld = stages[0] ?? [];
  const change = step.y.map((value, i) => value - (yOld[i] ?? 0));
  const terms = [
    change,
    change.map((delta, i) => h * (fOld[i] ?? 0) - delta),
    change.map((delta, i) => 2 * delta - h * ((f[i] ?? 0) + (fOld[i] ?? 0))),
    ...DOP853_D.map((row) => combined(stages, row, yOld.length).map((value) => h * value)),
  ];
  return (at) => {
    const x = (at - step.tOld) / h;
    const sum = terms.toReversed().reduce(
      (y, term, index) => y.map((value, i) => (value + (term[i] ?? 0)) * (index % 2 === 0 ? x : 1 - x)),
      yOld.map(() => 0),
    );
    return sum.map((value, i) => value + (yOld[i] ?? 0));
  };
}

export const RK45: Scheme = { c: RK45_C, a: RK45_A, b: RK45_B, errorOrder: 4, errorNorm: rk45ErrorNorm, dense: rk45Dense };

export const DOP853: Scheme = { c: DOP853_C, a: DOP853_A, b: DOP853_B, errorOrder: 7, errorNorm: dop853ErrorNorm, dense: dop853Dense };
