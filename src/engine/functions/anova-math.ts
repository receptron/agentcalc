/**
 * The analysis of variance tables of Excel's Analysis ToolPak ("Anova: Single Factor", "Two-Factor
 * With Replication", "Two-Factor Without Replication") as statsmodels' anova_lm (typ=1) answers them,
 * and Welch's one-way test for unequal variances as scipy.stats.f_oneway(equal_var=False).
 */

import { DIV_ZERO_ERROR, finiteOrNum, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { fUpper, fUpperQuantile } from "./distribution-families-math";
import { sampleMean } from "./sampleMean";

type Table = CellValue[][] | SpreadsheetError;

// The ToolPak's default alpha, at which its F crit column is the F distribution's upper quantile.
const ALPHA = 0.05;
const MIN_GROUPS = 2;
const SOURCE_HEADER: CellValue[] = ["Source of Variation", "SS", "df", "MS", "F", "P-value", "F crit"];
const WELCH_HEADER: CellValue[] = ["Source of Variation", "F", "df num", "df den", "P-value", "F crit"];

/** One source of variation: its sum of squares and degrees of freedom. */
interface Source {
  label: string;
  squares: number;
  degrees: number;
}

/** An F against the error's mean square, its right tail and the critical F at ALPHA; #DIV/0! with
 *  no error variance or no error degrees of freedom (one value per group), as ANOVA.TEST answers it. */
function tested(source: Source, error: Source): CellValue[] {
  if (error.degrees === 0) return [DIV_ZERO_ERROR, DIV_ZERO_ERROR, DIV_ZERO_ERROR];
  const errorMean = error.squares / error.degrees;
  const critical = finiteOrNum(fUpperQuantile(ALPHA, source.degrees, error.degrees));
  if (errorMean === 0) return [DIV_ZERO_ERROR, DIV_ZERO_ERROR, critical];
  const f = source.squares / source.degrees / errorMean;
  // Sums of squares that overflowed leave no F to test.
  if (!Number.isFinite(f)) return [NUM_ERROR, NUM_ERROR, critical];
  return [f, fUpper(f, source.degrees, error.degrees), critical];
}

const blanks = (count: number): CellValue[] => Array.from({ length: count }, () => "");

/** The ToolPak's rows: each tested source against the error, the error, and the total. */
function sourceRows(tests: readonly Source[], error: Source): CellValue[][] {
  const total = [...tests, error].reduce((sum, { squares, degrees }) => ({ squares: sum.squares + squares, degrees: sum.degrees + degrees }), {
    squares: 0,
    degrees: 0,
  });
  const meanSquare = ({ squares, degrees }: Source): CellValue => (degrees === 0 ? DIV_ZERO_ERROR : finiteOrNum(squares / degrees));
  const row = (source: Source): CellValue[] => [source.label, finiteOrNum(source.squares), source.degrees, meanSquare(source)];
  return [
    ...tests.map((source) => [...row(source), ...tested(source, error)]),
    [...row(error), ...blanks(3)],
    ["Total", finiteOrNum(total.squares), total.degrees, ...blanks(4)],
  ];
}

// ---------------------------------------------------------------- one factor

export interface OneWaySums {
  between: number;
  within: number;
}

/** The between-group and within-group sums of squares of one-way analysis of variance. */
export function oneWaySums(groups: readonly number[][]): OneWaySums {
  const grandMean = sampleMean(groups.flat());
  const groupMeans = groups.map(sampleMean);
  const between = groups.reduce((sum, group, index) => sum + group.length * ((groupMeans[index] ?? 0) - grandMean) ** 2, 0);
  const within = groups.reduce((sum, group, index) => sum + group.reduce((inner, value) => inner + (value - (groupMeans[index] ?? 0)) ** 2, 0), 0);
  return { between, within };
}

const tooFewGroups = (groups: readonly number[][], smallest: number): boolean => groups.length < MIN_GROUPS || groups.some((group) => group.length < smallest);

/** ANOVA.TABLE: Between Groups, Within Groups and Total, eta squared (between over total) beside
 *  the F. Fewer than two groups or an empty group: #DIV/0!, as ANOVA.TEST. */
export function oneWayTable(groups: number[][]): Table {
  if (tooFewGroups(groups, 1)) return DIV_ZERO_ERROR;
  const { between, within } = oneWaySums(groups);
  const count = groups.flat().length;
  const rows = sourceRows([{ label: "Between Groups", squares: between, degrees: groups.length - 1 }], {
    label: "Within Groups",
    squares: within,
    degrees: count - groups.length,
  });
  const eta = between + within === 0 ? DIV_ZERO_ERROR : finiteOrNum(between / (between + within));
  return [[...SOURCE_HEADER, "eta squared"], ...rows.map((row, index) => row.concat(index === 0 ? eta : ""))];
}

// ---------------------------------------------------------------- Welch

export interface WelchResult {
  f: number;
  numerator: number;
  denominator: number;
  p: number;
}

/** Each group's weight n / s²: #DIV/0! for a group that does not vary (scipy's NaN), #NUM! where
 *  the variance overflowed or underflowed to 0 though the values differ. */
function welchWeights(groups: readonly number[][]): number[] | SpreadsheetError {
  const variances = groups.map((group) => {
    const mean = sampleMean(group);
    return group.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (group.length - 1);
  });
  const flat = groups.some((group) => group.every((value) => value === group[0]));
  if (flat) return DIV_ZERO_ERROR;
  const weights = variances.map((variance, index) => (groups[index]?.length ?? 0) / variance);
  return weights.every((weight) => Number.isFinite(weight) && weight > 0) ? weights : NUM_ERROR;
}

/** Welch's F of groups with weights w = n / s²: the weighted spread of the means over 1 + 2(k − 2)
 *  / (k² − 1) · Σ (1 − w / W)² / (n − 1), with k − 1 and (k² − 1) / (3 Σ …) degrees of freedom.
 *  Fewer than two groups, a group of fewer than two values, or one that does not vary: #DIV/0!;
 *  sums that overflow: #NUM!. */
export function welchAnova(groups: number[][]): WelchResult | SpreadsheetError {
  const weights = tooFewGroups(groups, MIN_GROUPS) ? DIV_ZERO_ERROR : welchWeights(groups);
  if (isSpreadsheetErrorValue(weights)) return weights;
  const k = groups.length;
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const means = groups.map(sampleMean);
  const centre = weights.reduce((sum, weight, index) => sum + weight * (means[index] ?? 0), 0) / total;
  const spread = weights.reduce((sum, weight, index) => sum + weight * ((means[index] ?? 0) - centre) ** 2, 0) / (k - 1);
  const share = weights.reduce((sum, weight, index) => sum + (1 - weight / total) ** 2 / ((groups[index]?.length ?? 2) - 1), 0);
  const f = spread / (1 + ((2 * (k - 2)) / (k * k - 1)) * share);
  const denominator = (k * k - 1) / (3 * share);
  if (!Number.isFinite(f) || !Number.isFinite(denominator)) return NUM_ERROR;
  return { f, numerator: k - 1, denominator, p: fUpper(f, k - 1, denominator) };
}

/** ANOVA.TABLE(…, "welch"): Welch's F, its degrees of freedom, p and F crit. */
export function welchTable(groups: number[][]): Table {
  const result = welchAnova(groups);
  if (isSpreadsheetErrorValue(result)) return result;
  const { f, numerator, denominator, p } = result;
  return [WELCH_HEADER, ["Welch", f, numerator, denominator, p, fUpperQuantile(ALPHA, numerator, denominator)]];
}

// ---------------------------------------------------------------- two factors

/** The means of a balanced design: each row level's, each column's, each cell's, and the grand mean. */
interface DesignMeans {
  rows: number[];
  columns: number[];
  cells: number[][];
  grand: number;
}

/** The values of row level `level` (rows level·n .. level·n + n − 1) in column `column`. */
const cellValues = (table: readonly number[][], level: number, column: number, perSample: number): number[] =>
  table.slice(level * perSample, (level + 1) * perSample).map((row) => row[column] ?? 0);

function designMeans(table: readonly number[][], perSample: number): DesignMeans {
  const [levels, width] = [table.length / perSample, table[0]?.length ?? 0];
  const cells = Array.from({ length: levels }, (_, level) =>
    Array.from({ length: width }, (_column, column) => sampleMean(cellValues(table, level, column, perSample))),
  );
  const rows = cells.map((cellMeans) => sampleMean(cellMeans));
  const columns = Array.from({ length: width }, (_, column) => sampleMean(cells.map((cellMeans) => cellMeans[column] ?? 0)));
  return { rows, columns, cells, grand: sampleMean(rows) };
}

const sumOfSquares = (values: readonly number[], centre: number): number => values.reduce((sum, value) => sum + (value - centre) ** 2, 0);

/** The two factors' sums of squares, their interaction's, and the replicates' about their cell means. */
function twoFactorSums(table: readonly number[][], perSample: number): { rows: number; columns: number; interaction: number; within: number } {
  const means = designMeans(table, perSample);
  const width = means.columns.length;
  const interaction = means.cells.reduce(
    (sum, cellMeans, level) =>
      sum + cellMeans.reduce((inner, mean, column) => inner + (mean - (means.rows[level] ?? 0) - (means.columns[column] ?? 0) + means.grand) ** 2, 0),
    0,
  );
  const within = table.reduce(
    (sum, row, index) => sum + row.reduce((inner, value, column) => inner + (value - (means.cells[Math.floor(index / perSample)]?.[column] ?? 0)) ** 2, 0),
    0,
  );
  return {
    rows: width * perSample * sumOfSquares(means.rows, means.grand),
    columns: means.rows.length * perSample * sumOfSquares(means.columns, means.grand),
    interaction: perSample * interaction,
    within,
  };
}

/** ANOVA2: rows of `perSample` replicates per level of the row factor, a column per level of the
 *  column factor. With replication: Sample, Columns, Interaction against Within; without (one
 *  row per level): Rows and Columns against Error, the interaction being the error. Rows that are
 *  not a whole number of samples: #N/A (the ToolPak refuses unbalanced data); fewer than two
 *  levels of either factor: #DIV/0!. */
export function twoFactorTable(table: number[][], perSample: number, effectSizes = false): Table {
  if (table.length % perSample !== 0) return NA_ERROR;
  const [levels, width] = [table.length / perSample, table[0]?.length ?? 0];
  if (levels < MIN_GROUPS || width < MIN_GROUPS) return DIV_ZERO_ERROR;
  const sums = twoFactorSums(table, perSample);
  const factors = [
    { label: perSample > 1 ? "Sample" : "Rows", squares: sums.rows, degrees: levels - 1 },
    { label: "Columns", squares: sums.columns, degrees: width - 1 },
  ];
  const interaction = { label: "Interaction", squares: sums.interaction, degrees: (levels - 1) * (width - 1) };
  const tabled = (tests: Source[], error: Source): CellValue[][] => (effectSizes ? withPartialEta(tests, error) : [SOURCE_HEADER, ...sourceRows(tests, error)]);
  if (perSample === 1) return tabled(factors, { ...interaction, label: "Error" });
  return tabled([...factors, interaction], { label: "Within", squares: sums.within, degrees: levels * width * (perSample - 1) });
}

/** The table with partial eta squared beside each tested source: its sum of squares over itself and the
 *  error's together, #DIV/0! when both are 0. */
function withPartialEta(tests: readonly Source[], error: Source): CellValue[][] {
  const eta = ({ squares }: Source): CellValue => (squares + error.squares === 0 ? DIV_ZERO_ERROR : finiteOrNum(squares / (squares + error.squares)));
  const effects = tests.map(eta);
  return [[...SOURCE_HEADER, "partial eta squared"], ...sourceRows(tests, error).map((row, index) => row.concat([effects[index] ?? ""]))];
}
