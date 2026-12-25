/**
 * DID's rules: difference in differences by least squares, as pyfixest's `feols("y ~ treated*post + x")`, or with
 * event_time a common-adoption event study, y on treated, a dummy per relative period but −1 and treated times each,
 * and the covariates. Errors are pyfixest's iid (RSS/(n − k) times (XᵀX)⁻¹, tested by t over n − k) or, with
 * clusters, its CRV1 (the clustered sandwich times G/(G − 1)·(n − 1)/(n − k), tested by t over G − 1). A design that is
 * not of full rank, as when a treatment-period cell is empty, is #NUM!.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { isTooLargeToLayOut } from "./completeRows";
import { coefficientTable, labelledRows } from "./econometric-table-math";
import type { ScoreSource } from "./exact-scores-math";
import { inference } from "./ols-math";
import { baseCovariance, fullRankFit, scaledCovariance, type PanelCovariance } from "./full-rank-fit-math";
import { timesPowerOfTwo } from "./scaledNumber";
import { exponentOf } from "./treatment-effect-scale-math";

type Read<T> = T | SpreadsheetError;

/** The relative period the event study leaves out, so every other period is measured against it. */
const REFERENCE_PERIOD = -1;

/** DID's data: y, the 0/1 treated and post columns, the covariates and their names, and each row's relative period
 *  when it is an event study. */
export interface DidData {
  ys: number[];
  treated: number[];
  post: number[];
  covariates: number[][];
  names: CellValue[];
  eventTimes: number[] | null;
}

/** A design's columns, the constant first, and their names. */
interface Design {
  columns: number[][];
  names: CellValue[];
}

export const isBinary = (values: readonly number[]): boolean => values.every((value) => value === 0 || value === 1);

/** The table's columns carried in y's units (coef, std err and the interval's ends); t and p have none. */
const Y_UNIT_COLUMNS = [1, 2, 5, 6];

/** The relative periods but the reference, in order. */
const periodsOf = (eventTimes: readonly number[]): number[] => [...new Set(eventTimes)].filter((k) => k !== REFERENCE_PERIOD).sort((a, b) => a - b);

/** The event study's columns: a dummy per period, then treated times each. */
function eventColumns(treated: readonly number[], eventTimes: readonly number[]): Design {
  const periods = periodsOf(eventTimes);
  const dummies = periods.map((k) => eventTimes.map((e) => Number(e === k)));
  const interactions = dummies.map((dummy) => dummy.map((value, i) => value * (treated[i] ?? 0)));
  return { columns: [...dummies, ...interactions], names: [...periods.map((k) => `event_time=${k}`), ...periods.map((k) => `treated:event_time=${k}`)] };
}

/** The design: the constant, treated, then post and treated·post (or the event study's columns), then the covariates. */
function designOf(data: DidData): Design {
  const ones = data.ys.map(() => 1);
  const effects: Design =
    data.eventTimes === null
      ? { columns: [data.post, data.post.map((p, i) => p * (data.treated[i] ?? 0))], names: ["post", "treated:post"] }
      : eventColumns(data.treated, data.eventTimes);
  return { columns: [ones, data.treated, ...effects.columns, ...data.covariates], names: ["const", "treated", ...effects.names, ...data.names] };
}

/** The design's width, counted before it is built: an event study has two columns per period. */
const widthOf = ({ eventTimes, covariates }: DidData): number => 2 + 2 * (eventTimes === null ? 1 : periodsOf(eventTimes).length) + covariates.length;

/** What makes the data DID's: treated and post 0 or 1, relative periods whole numbers, post where and only where the
 *  period is at least 0. */
function isDidData({ treated, post, eventTimes }: DidData): boolean {
  if (!isBinary(treated) || !isBinary(post)) return false;
  if (eventTimes === null) return true;
  return eventTimes.every((e, i) => Number.isInteger(e) && Number(e >= 0) === post[i]);
}

/** The coefficients' covariance and the t test's degrees of freedom; the exact scores refit `source`'s y. */
function inferenceOf(
  design: number[][],
  fitted: { source: ScoreSource; residuals: readonly number[] },
  type: PanelCovariance,
): { covariance: Read<number[][]>; degrees: number } {
  const { source, residuals } = fitted;
  const [n, k] = [residuals.length, design.length];
  if (type.kind !== "clustered") return { covariance: baseCovariance(design, residuals, true, type, n - k, source), degrees: n - k };
  const factor = (type.count / (type.count - 1)) * ((n - 1) / (n - k));
  return { covariance: scaledCovariance(baseCovariance(design, residuals, true, type, n - k, source), factor), degrees: type.count - 1 };
}

/** The exact scores refit y and the covariates as given: centring y rounds each value on its own, and the constant takes
 *  the origin, so only the fitted units' powers of two are carried. */
function originalSource(data: DidData, units: FittedUnits): ScoreSource {
  const exponent = units.y.scale + units.y.second;
  return { kind: "refit", ys: data.ys, unitsPower: exponent, design: designOf(data).columns, powers: units.exponents.map((power) => exponent - power) };
}

/** y about its first value: y brought near 1 by 2^-scale, the deviations by a further 2^-second. */
interface YAboutOrigin {
  origin: number;
  scale: number;
  second: number;
  deviations: number[];
}

/** The data as it is fitted: y about its first value and near 1, each covariate near 1, all by powers of two; with
 *  y's origin and each coefficient's power of two (y's less its covariate's) to carry the answers back. */
interface FittedUnits {
  data: DidData;
  y: YAboutOrigin;
  exponents: number[];
}

/** y about its first value, brought near 1 before and after the subtraction so that neither can overflow. */
function yAboutOrigin(ys: readonly number[]): YAboutOrigin {
  const [origin = 0, scale] = [ys[0], exponentOf(ys)];
  const centred = ys.map((y) => timesPowerOfTwo(y, -scale) - timesPowerOfTwo(origin, -scale));
  const second = exponentOf(centred);
  return { origin, scale, second, deviations: centred.map((d) => timesPowerOfTwo(d, -second)) };
}

/** A common offset of y moves only the constant and a power-of-two change of y's or a covariate's units only that
 *  coefficient's units, so the fit sees neither: squared residuals and scores can then neither overflow nor underflow. */
function fittedUnits(data: DidData): FittedUnits {
  const y = yAboutOrigin(data.ys);
  const exponent = y.scale + y.second;
  const covariateExponents = data.covariates.map(exponentOf);
  const covariates = data.covariates.map((column, j) => column.map((x) => timesPowerOfTwo(x, -(covariateExponents[j] ?? 0))));
  const fixed = Array.from({ length: widthOf(data) - data.covariates.length }, () => exponent);
  return { data: { ...data, ys: y.deviations, covariates }, y, exponents: [...fixed, ...covariateExponents.map((x) => exponent - x)] };
}

/** A coefficient row's cells carried back by 2^exponent; one past the doubles is #NUM!. */
const inYUnits = (row: readonly CellValue[], exponent: number): CellValue[] =>
  row.map((cell, column) => {
    if (typeof cell !== "number" || !Y_UNIT_COLUMNS.includes(column)) return cell;
    const value = timesPowerOfTwo(cell, exponent);
    return Number.isFinite(value) ? value : NUM_ERROR;
  });

/** The constant's row: moved back by y's origin and its t, p and interval formed again, in y's units at a power of two
 *  near 1, where neither the sum nor the test can leave the doubles; only then carried to y's units. */
function constantRow(row: readonly CellValue[], y: YAboutOrigin, degrees: number): CellValue[] {
  const [name = "", fitted, error] = row;
  if (typeof fitted !== "number" || typeof error !== "number") return inYUnits(row, y.scale + y.second);
  const coefficient = timesPowerOfTwo(fitted, y.second) + timesPowerOfTwo(y.origin, -y.scale);
  const standardError = timesPowerOfTwo(error, y.second);
  return inYUnits([name, coefficient, standardError, ...inference(coefficient, standardError, degrees)], y.scale);
}

/** The coefficient table, fitted in the units fittedUnits chooses and carried back to y's and the covariates'. */
function scaledTable(data: DidData, type: PanelCovariance): Read<CellValue[][]> {
  const units = fittedUnits(data);
  const design = designOf(units.data);
  const fit = fullRankFit(design.columns, units.data.ys, true);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const { covariance, degrees } = inferenceOf(design.columns, { source: originalSource(data, units), residuals: fit.residuals }, type);
  const [header = [], ...rows] = coefficientTable("", { names: design.names, coefficients: fit.coefficients, covariance }, degrees);
  return [header, ...rows.map((row, k) => (k === 0 ? constantRow(row, units.y, degrees) : inYUnits(row, units.exponents[k] ?? 0)))];
}

/** DID's table: the coefficients with t tests, then the observations, residual degrees of freedom and clusters. A
 *  design at least as wide as it is tall, or too large to lay out, is refused before it is built. */
export function didSummary(data: DidData, type: PanelCovariance): Read<CellValue[][]> {
  if (!isDidData(data)) return NUM_ERROR;
  const [n, width] = [data.ys.length, widthOf(data)];
  if (n <= width || isTooLargeToLayOut(n, width)) return NUM_ERROR;
  const table = scaledTable(data, type);
  if (isSpreadsheetErrorValue(table)) return table;
  const clusters: [string, CellValue][] = type.kind === "clustered" ? [["No. Clusters", type.count]] : [];
  return [...table, ...labelledRows([["No. Observations", n], ["Df Residuals", n - width], ...clusters])];
}
