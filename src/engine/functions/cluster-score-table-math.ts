/**
 * CLUSTER.SCORE over a table and a labelling: the data read listwise (completeRows.ts) and paired with the
 * labels by row, then the scores of cluster-internal-scores-math.ts, the per-row silhouettes laid back
 * beside the rows. Pure.
 */

import { CALC_ERROR, finiteOrNum, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { alignedRows, completeRows, type CompleteRows } from "./completeRows";
import { calinskiHarabasz, clusterCountFailure, daviesBouldin, silhouetteSamples, type LabelledRows } from "./cluster-internal-scores-math";
import { distanceOver, EUCLIDEAN, MAX_DISTANCE_PAIRS, type Metric } from "./distance-metrics-math";
import { labelClasses } from "./label-classes-math";
import { labelOf, type Label } from "./metric-pairs-math";
import { cellAt, denseCells, type SparseCells } from "../sparseCells";

export const CLUSTER_SCORES = ["silhouette", "silhouette_samples", "calinski_harabasz", "davies_bouldin"] as const;
export type ClusterScore = (typeof CLUSTER_SCORES)[number];

interface PairedRows {
  labelled: LabelledRows;
  /** The table's rows, `kept` naming those paired with a label. */
  placed: CompleteRows;
}

/** The data rows holding a number in every column and a label beside them: the first error cell (data first),
 *  #N/A for labels of another length than the data's rows, #CALC! when no row is left. */
export const labelledRows = (grid: CellArray, labelCells: readonly CellValue[]): PairedRows | SpreadsheetError =>
  labelledCompleteRows(completeRows(grid), denseCells(labelCells));

/** labelledRows of the data's complete rows and the labels as stored cells, so a labelling too large to lay out
 *  is read only at its kept places. */
export function labelledCompleteRows(data: CompleteRows | SpreadsheetError, labelCells: SparseCells): PairedRows | SpreadsheetError {
  if (isSpreadsheetErrorValue(data)) return data;
  const failed = labelCells.values.find((cell) => isSpreadsheetErrorValue(cell));
  if (failed) return failed;
  if (labelCells.size !== data.height) return NA_ERROR;
  const labelAt = cellAt(labelCells);
  const used = data.kept.flatMap((row, at) => {
    const cell = labelAt(row);
    const label = cell === "" ? null : labelOf(cell);
    return label === null ? [] : [{ row, values: data.rows[at] ?? [], label }];
  });
  if (used.length === 0) return CALC_ERROR;
  const labels: Label[] = used.map(({ label }) => label);
  return { labelled: { rows: used.map(({ values }) => values), labels: labelClasses(labels) }, placed: { ...data, kept: used.map(({ row }) => row) } };
}

/** The silhouettes, #NUM! past the pair cap, the distance's error (a singular Mahalanobis covariance) first. */
function silhouettes({ labelled }: PairedRows, metric: Metric): number[] | SpreadsheetError {
  if (labelled.rows.length * labelled.rows.length > MAX_DISTANCE_PAIRS) return NUM_ERROR;
  const distance = distanceOver(metric, labelled.rows);
  return isSpreadsheetErrorValue(distance) ? distance : silhouetteSamples(labelled, distance);
}

const meanOrError = (values: readonly number[]): number | SpreadsheetError => finiteOrNum(values.reduce((sum, value) => sum + value, 0) / values.length);

/** The silhouette's answer: the mean, or a column beside the table's rows. */
function silhouetteAnswer(paired: PairedRows, metric: Metric, score: ClusterScore): CellArray | number | SpreadsheetError {
  const samples = silhouettes(paired, metric);
  if (isSpreadsheetErrorValue(samples)) return samples;
  if (score === "silhouette") return meanOrError(samples);
  return alignedRows(
    samples.map((value) => [finiteOrNum(value)]),
    paired.placed,
    1,
  );
}

/** CLUSTER.SCORE: #DIV/0! for fewer than two clusters or as many as rows; a distance other than Euclidean is
 *  #VALUE! for the two scores defined on it. */
export function clusterScore(paired: PairedRows, score: ClusterScore, metric: Metric): CellArray | number | SpreadsheetError {
  const silhouette = score === "silhouette" || score === "silhouette_samples";
  if (!silhouette && metric.name !== EUCLIDEAN.name) return VALUE_ERROR;
  const failed = clusterCountFailure(paired.labelled);
  if (failed) return failed;
  if (silhouette) return silhouetteAnswer(paired, metric, score);
  return finiteOrNum(score === "calinski_harabasz" ? calinskiHarabasz(paired.labelled) : daviesBouldin(paired.labelled));
}
