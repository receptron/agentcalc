/**
 * MCD's answer laid out: the reweighted covariance or location, or a column beside the table's rows of each row's robust
 * distance, whether it is an outlier, or whether the reweighted estimate rests on it. Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { alignedRows, type CompleteRows } from "./completeRows";
import { chiSquareUpperQuantile } from "./distribution-families-math";
import { minCovDet, REWEIGHT_TAIL, type McdFit } from "./mcd-math";

export const MCD_PARTS = ["covariance", "location", "distance", "outliers", "support"] as const;
export type McdPart = (typeof MCD_PARTS)[number];

export interface McdRequest {
  data: CompleteRows;
  part: McdPart;
  fraction: number | null;
  nextWord: () => number;
}

const column = (cells: readonly CellValue[], data: CompleteRows): CellArray | SpreadsheetError =>
  alignedRows(
    cells.map((cell) => [cell]),
    data,
    1,
  );

/** A row is an outlier when its squared robust distance is not below the chi-square's upper REWEIGHT_TAIL point. */
function outliers(fit: McdFit): boolean[] {
  const cutoff = chiSquareUpperQuantile(REWEIGHT_TAIL, fit.location.length);
  return fit.distances.map((distance) => !(distance < cutoff));
}

/** The part asked for of a fit over `data`. */
function laidOut(fit: McdFit, part: McdPart, data: CompleteRows): CellArray | SpreadsheetError {
  if (part === "covariance") return fit.covariance;
  if (part === "location") return [fit.location];
  if (part === "support") return column(fit.support, data);
  if (part === "outliers") return column(outliers(fit), data);
  return column(
    fit.distances.map((distance) => Math.sqrt(distance)),
    data,
  );
}

/** MCD: #NUM! for a support fraction outside (0, 1], fewer than two complete rows, or a singular covariance. */
export function mcdTable({ data, part, fraction, nextWord }: McdRequest): CellArray | SpreadsheetError {
  if (fraction !== null && !(fraction > 0 && fraction <= 1)) return NUM_ERROR;
  const fit = minCovDet(data.rows, fraction, nextWord);
  return "location" in fit ? laidOut(fit, part, data) : fit;
}
