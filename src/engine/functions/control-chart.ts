/**
 * CONTROL.CHART and CAPABILITY: not Excel functions; the Shewhart, EWMA and CUSUM charts and the capability
 * indices of R's qcc. Measurements are a table with a subgroup per row, or one row or column of values in order
 * cut into subgroups of the size given; counts for the attribute charts are one row or column. The rules live in
 * control-chart-math.ts.
 */

import { holdsNumber } from "../numericCoercion";
import { functionRegistry, toNumber, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, finiteOrNum, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import {
  attributeChart,
  capabilityBasis,
  capabilityIndices,
  CHART_KINDS,
  isOutOfControl,
  LARGEST_RANGE_SIZE,
  measurementCharts,
  type ChartKind,
  type ChartPoint,
} from "./control-chart-math";
import { cellGrid, isLeftOut, numberArg, numbersArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const [VALUES_AT, CHART_AT, SUBGROUP_AT, PART_AT] = [0, 1, 2, 3];
const [LSL_AT, USL_AT, CAPABILITY_SUBGROUP_AT] = [1, 2, 3];
const PARTS: readonly ("chart" | "dispersion")[] = ["chart", "dispersion"];
const ATTRIBUTE_CHARTS: readonly ChartKind[] = ["p", "np", "c", "u"];
const CHART_HEADER = ["point", "value", "center", "lcl", "ucl", "out_of_control"];
const CUSUM_HEADER = ["point", "upper", "lower", "lcl", "ucl", "out_of_control"];

/** A table's cells as numbers: an error cell is the answer, a blank or other text #VALUE!. */
function numberRows(grid: readonly (readonly CellValue[])[]): Read<number[][]> {
  const error = grid.flat().find(isSpreadsheetErrorValue);
  if (error) return error;
  return grid.flat().every(holdsNumber) && grid.flat().length > 0 ? grid.map((row) => row.map(toNumber)) : VALUE_ERROR;
}

const isSeries = (rows: readonly (readonly number[])[]): boolean => rows.length === 1 || rows.every((row) => row.length === 1);

/** A subgroup size left out, or a whole number from 1. */
function sizeArg(args: string[], context: FunctionContext, at: number): Read<number | undefined> {
  if (isLeftOut(args, at)) return undefined;
  const size = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(size)) return size;
  return Number.isInteger(size) && size >= 1 ? size : NUM_ERROR;
}

/** The subgroups: a table's rows, or a series cut into consecutive runs of `size` (1 when left out). */
function measurementGroups(args: string[], context: FunctionContext, sizeAt: number): Read<number[][]> {
  const rows = numberRows(cellGrid(args, context, VALUES_AT));
  if (isSpreadsheetErrorValue(rows)) return rows;
  const size = sizeArg(args, context, sizeAt);
  if (isSpreadsheetErrorValue(size)) return size;
  if (!isSeries(rows)) return size === undefined || size === rows[0]?.length ? rows : VALUE_ERROR;
  const values = rows.flat();
  const width = size ?? 1;
  if (values.length % width !== 0) return VALUE_ERROR;
  return Array.from({ length: values.length / width }, (_, at) => values.slice(at * width, (at + 1) * width));
}

/** Whether the subgroups suit the chart: single values for i-mr, sizes 2 to 50 for ranges, two values at least. */
function fitsChart(groups: readonly (readonly number[])[], kind: ChartKind | "capability"): boolean {
  const size = groups[0]?.length ?? 0;
  if (kind === "i-mr" && size !== 1) return false;
  if ((kind === "xbar-r" || kind === "xbar-s") && size < 2) return false;
  return kind === "xbar-s" || size <= LARGEST_RANGE_SIZE;
}

const tooFew = (groups: readonly (readonly number[])[]): boolean => groups.length === 0 || (groups[0]?.length === 1 && groups.length < 2);

/** Each point's row: its number, statistic (CUSUM's two sums), limits and whether it is out of control. */
const chartRows = (points: readonly ChartPoint[], firstPoint: number, kind: ChartKind): CellValue[][] => [
  kind === "cusum" ? CUSUM_HEADER : CHART_HEADER,
  ...points.map((point, at) => {
    const middle = kind === "cusum" ? [] : [point.center];
    return [firstPoint + at, ...[...point.statistics, ...middle, point.lcl, point.ucl].map(finiteOrNum), isOutOfControl(point)];
  }),
];

function measurementAnswer(args: string[], context: FunctionContext, kind: ChartKind, part: "chart" | "dispersion"): CellValue[][] | CellValue {
  const groups = measurementGroups(args, context, SUBGROUP_AT);
  if (isSpreadsheetErrorValue(groups)) return groups;
  if (!fitsChart(groups, kind)) return NUM_ERROR;
  if (tooFew(groups)) return DIV_ZERO_ERROR;
  const charts = measurementCharts(groups, kind);
  if (kind === "cusum" && !charts.chart.every((point) => point.statistics.every(Number.isFinite))) return DIV_ZERO_ERROR;
  if (part === "chart") return chartRows(charts.chart, 1, kind);
  return charts.dispersion === undefined ? VALUE_ERROR : chartRows(charts.dispersion, groups[0]?.length === 1 ? 2 : 1, kind);
}

/** Each sample's size: one number for all, or one per count; c has none. */
function sampleSizes(args: string[], context: FunctionContext, kind: ChartKind, count: number): Read<number[]> {
  if (kind === "c") return isLeftOut(args, SUBGROUP_AT) ? Array.from({ length: count }, () => 1) : VALUE_ERROR;
  if (isLeftOut(args, SUBGROUP_AT)) return VALUE_ERROR;
  const sizes = numbersArg(args, context, SUBGROUP_AT);
  if (isSpreadsheetErrorValue(sizes)) return sizes;
  const each = sizes.length === 1 ? Array.from({ length: count }, () => sizes[0] ?? 0) : sizes;
  if (each.length !== count || (kind === "np" && new Set(each).size > 1)) return VALUE_ERROR;
  return each.every((size) => size > 0) ? each : NUM_ERROR;
}

function attributeAnswer(args: string[], context: FunctionContext, kind: ChartKind, part: "chart" | "dispersion"): CellValue[][] | CellValue {
  const rows = numberRows(cellGrid(args, context, VALUES_AT));
  if (isSpreadsheetErrorValue(rows)) return rows;
  if (!isSeries(rows)) return VALUE_ERROR;
  const counts = rows.flat();
  const sizes = sampleSizes(args, context, kind, counts.length);
  if (isSpreadsheetErrorValue(sizes)) return sizes;
  const bounded = kind === "p" || kind === "np";
  if (counts.some((count, at) => count < 0 || (bounded && count > (sizes[at] ?? 0)))) return NUM_ERROR;
  return part === "chart" ? chartRows(attributeChart(counts, sizes, kind), 1, kind) : VALUE_ERROR;
}

// CONTROL.CHART(values, chart, [subgroup], [part])
const controlChartHandler: FunctionHandler = (args, context) => {
  const kind = wordArg(args, context, CHART_AT, CHART_KINDS, "i-mr");
  if (isSpreadsheetErrorValue(kind)) return kind;
  const part = wordArg(args, context, PART_AT, PARTS, "chart");
  if (isSpreadsheetErrorValue(part)) return part;
  return ATTRIBUTE_CHARTS.includes(kind) ? attributeAnswer(args, context, kind, part) : measurementAnswer(args, context, kind, part);
};

/** A specification limit that may be left out. */
const limitArg = (args: string[], context: FunctionContext, at: number): Read<number | undefined> =>
  isLeftOut(args, at) ? undefined : numberArg(args, context, at);

const indexValue = (value: number | undefined, sigma: number): CellValue => {
  if (value === undefined) return NA_ERROR;
  return sigma > 0 ? finiteOrNum(value) : DIV_ZERO_ERROR;
};

// CAPABILITY(values, lsl, usl, [subgroup])
const capabilityHandler: FunctionHandler = (args, context) => {
  const groups = measurementGroups(args, context, CAPABILITY_SUBGROUP_AT);
  if (isSpreadsheetErrorValue(groups)) return groups;
  const [lsl, usl] = [limitArg(args, context, LSL_AT), limitArg(args, context, USL_AT)];
  if (isSpreadsheetErrorValue(lsl)) return lsl;
  if (isSpreadsheetErrorValue(usl)) return usl;
  if (lsl === undefined && usl === undefined) return VALUE_ERROR;
  if ((lsl !== undefined && usl !== undefined && lsl >= usl) || !fitsChart(groups, "capability")) return NUM_ERROR;
  if (groups.flat().length < 2 || tooFew(groups)) return DIV_ZERO_ERROR;
  const { mean, sigmaWithin, sigmaOverall } = capabilityBasis(groups);
  const within = capabilityIndices(mean, sigmaWithin, lsl, usl).map((value) => indexValue(value, sigmaWithin));
  const overall = capabilityIndices(mean, sigmaOverall, lsl, usl).map((value) => indexValue(value, sigmaOverall));
  const names = ["cp", "cpl", "cpu", "cpk", "pp", "ppl", "ppu", "ppk", "mean", "sigma_within", "sigma_overall"];
  const values = [...within, ...overall, ...[mean, sigmaWithin, sigmaOverall].map(finiteOrNum)];
  return names.map((name, at) => [name, values[at] ?? NA_ERROR]);
};

[
  {
    name: "CONTROL.CHART",
    handler: controlChartHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      'A control chart as R\'s qcc draws it: chart "i-mr", "xbar-r", "xbar-s" (measurements: a table with a subgroup per row, or a series cut into subgroups of size subgroup), "p", "np", "u" (counts, subgroup the sample sizes), "c", "ewma" (λ 0.2) or "cusum" (k ½, h 5); spills a header and per point its value, centre line, lower and upper limits and whether it lies outside them; part "dispersion" the MR, R or S chart (not an Excel function)',
    examples: ['CONTROL.CHART(B2:F26, "xbar-r")', 'CONTROL.CHART(B2:B30, "p", C2:C30)', 'CONTROL.CHART(B2:B50, "i-mr", , "dispersion")'],
  },
  {
    name: "CAPABILITY",
    handler: capabilityHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      "The process capability indices Cp, Cpl, Cpu and Cpk from the within-subgroup σ (mean range over d2, or mean moving range over d2(2) for single values) and Pp, Ppl, Ppu and Ppk from the overall sample standard deviation, then the mean and both σ; lsl or usl may be left out for a one-sided specification (not an Excel function)",
    examples: ["CAPABILITY(B2:F26, 9.5, 10.5)", "CAPABILITY(B2:B100, , 12, 4)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
