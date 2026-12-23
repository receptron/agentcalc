/**
 * DID's rules: difference in differences by least squares, as pyfixest's `feols("y ~ treated*post + x")`, or with
 * event_time a common-adoption event study, y on treated, a dummy per relative period but −1 and treated times each,
 * and the covariates. Errors are pyfixest's iid (RSS/(n − k) times (XᵀX)⁻¹, tested by t over n − k) or, with
 * clusters, its CRV1 (the clustered sandwich times G/(G − 1)·(n − 1)/(n − k), tested by t over G − 1). A design that is
 * not of full rank, as when a treatment-period cell is empty, is #NUM!.
 */

import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { coefficientTable, labelledRows } from "./econometric-table-math";
import { baseCovariance, fullRankCoefficients, residualsOf, scaledCovariance, type PanelCovariance } from "./full-rank-fit-math";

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

/** DID's table: the coefficients with t tests, then the observations, residual degrees of freedom and clusters. */
export function didSummary(data: DidData, type: PanelCovariance): Read<CellValue[][]> {
  if (!isDidData(data)) return NUM_ERROR;
  const design = designOf(data);
  if (data.ys.length <= design.columns.length) return NUM_ERROR;
  const coefficients = fullRankCoefficients(design.columns, data.ys, true);
  if (isSpreadsheetErrorValue(coefficients)) return coefficients;
  const { covariance, degrees } = inferenceOf(design.columns, residualsOf(data.ys, design.columns, coefficients), type);
  const table = coefficientTable("", { names: design.names, coefficients, covariance }, degrees);
  const clusters: [string, CellValue][] = type.kind === "clustered" ? [["No. Clusters", type.count]] : [];
  return [...table, ...labelledRows([["No. Observations", data.ys.length], ["Df Residuals", data.ys.length - design.columns.length], ...clusters])];
}
