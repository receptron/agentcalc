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
import { baseCovariance, fullRankCoefficients, residualsOf, scaledCovariance, type PanelCovariance } from "./full-rank-fit-math";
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

const isBinary = (values: readonly number[]): boolean => values.every((value) => value === 0 || value === 1);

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

/** The coefficients' covariance and the t test's degrees of freedom. */
function inferenceOf(design: number[][], residuals: readonly number[], type: PanelCovariance): { covariance: Read<number[][]>; degrees: number } {
  const [n, k] = [residuals.length, design.length];
  if (type.kind !== "clustered") return { covariance: baseCovariance(design, residuals, true, type, n - k), degrees: n - k };
  const factor = (type.count / (type.count - 1)) * ((n - 1) / (n - k));
  return { covariance: scaledCovariance(baseCovariance(design, residuals, true, type, n - k), factor), degrees: type.count - 1 };
}

/** A coefficient row's cells in y's units carried back by 2^exponent; one past the doubles is #NUM!. */
const inYUnits = (row: readonly CellValue[], exponent: number): CellValue[] =>
  row.map((cell, column) => {
    if (typeof cell !== "number" || !Y_UNIT_COLUMNS.includes(column)) return cell;
    const value = timesPowerOfTwo(cell, exponent);
    return Number.isFinite(value) ? value : NUM_ERROR;
  });

/** The coefficient table, fitted with y brought near 1 by a power of two, so that squared residuals and scores can
 *  neither overflow nor underflow, and carried back to y's units. */
function scaledTable(data: DidData, design: Design, type: PanelCovariance): Read<CellValue[][]> {
  const exponent = exponentOf(data.ys);
  const ys = data.ys.map((y) => timesPowerOfTwo(y, -exponent));
  const coefficients = fullRankCoefficients(design.columns, ys, true);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const { covariance, degrees } = inferenceOf(design.columns, residualsOf(ys, design.columns, coefficients), type);
  const [header = [], ...rows] = coefficientTable("", { names: design.names, coefficients, covariance }, degrees);
  return [header, ...rows.map((row) => inYUnits(row, exponent))];
}

/** DID's table: the coefficients with t tests, then the observations, residual degrees of freedom and clusters. A
 *  design no wider than it is tall, or too large to lay out, is refused before it is built. */
export function didSummary(data: DidData, type: PanelCovariance): Read<CellValue[][]> {
  if (!isDidData(data)) return NUM_ERROR;
  const [n, width] = [data.ys.length, widthOf(data)];
  if (n <= width || isTooLargeToLayOut(n, width)) return NUM_ERROR;
  const table = scaledTable(data, designOf(data), type);
  if (isSpreadsheetErrorValue(table)) return table;
  const clusters: [string, CellValue][] = type.kind === "clustered" ? [["No. Clusters", type.count]] : [];
  return [...table, ...labelledRows([["No. Observations", n], ["Df Residuals", n - width], ...clusters])];
}
