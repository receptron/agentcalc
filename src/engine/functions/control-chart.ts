/**
 * CONTROL.CHART and CAPABILITY: not Excel functions; the Shewhart, EWMA and CUSUM charts and the capability
 * indices of R's qcc. Measurements are a table with a subgroup per row, or one row or column of values in order
 * cut into subgroups of the size given; counts for the attribute charts are one row or column. Arguments are read
 * in order, the first that fails answering; the rules live in control-chart-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, finiteOrNum, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import {
  attributeChart,
  capabilityBasis,
  capabilityIndices,
  CHART_KINDS,
  framedValue,
  isFinitePoint,
  isOutOfControl,
  LARGEST_RANGE_SIZE,
  measurementCharts,
  unframed,
  type Capability,
  type ChartKind,
  type ChartPoint,
} from "./control-chart-math";
import { matrixArg } from "./matrix";
import { compensatedSum } from "./multivariate-sample-math";
import { fitsInSheet } from "../cellArray";
import { timesPowerOfTwo } from "./scaledNumber";
import { isLeftOut, numberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";

const [VALUES_AT, CHART_AT, SUBGROUP_AT, PART_AT] = [0, 1, 2, 3];
const [LSL_AT, USL_AT, CAPABILITY_SUBGROUP_AT] = [1, 2, 3];
const PARTS: readonly ("chart" | "dispersion")[] = ["chart", "dispersion"];
const ATTRIBUTE_CHARTS: readonly ChartKind[] = ["p", "np", "c", "u"];
const DISPERSION_CHARTS: readonly ChartKind[] = ["i-mr", "xbar-r", "xbar-s"];
const CHART_HEADER = ["point", "value", "center", "lcl", "ucl", "out_of_control"];
const CUSUM_HEADER = ["point", "upper", "lower", "lcl", "ucl", "out_of_control"];
const CAPABILITY_NAMES = ["cp", "cpl", "cpu", "cpk", "pp", "ppl", "ppu", "ppk", "mean", "sigma_within", "sigma_overall"];

type Groups = number[][];

/** The values' table: every cell a number, the first error cell answering, a blank or text #VALUE! (a reference
 *  past the sheet is that without being laid out). */
const numberRows = (args: string[], context: FunctionContext): Read<Groups> => matrixArg(args, context, VALUES_AT);

const isSeries = (rows: Groups): boolean => rows.length === 1 || rows.every((row) => row.length === 1);

/** A subgroup size left out, or a whole number from 1. */
function sizeArg(args: string[], context: FunctionContext, at: number): Read<number | undefined> {
  if (isLeftOut(args, at)) return undefined;
  const size = numberArg(args, context, at);
  if (isSpreadsheetErrorValue(size)) return size;
  return Number.isInteger(size) && size >= 1 ? size : NUM_ERROR;
}

/** The subgroups: a table's rows, or a series cut into consecutive runs of `size` (1 when left out). */
function subgroups(rows: Groups, size: number | undefined): Read<Groups> {
  if (!isSeries(rows)) return size === undefined || size === rows[0]?.length ? rows : VALUE_ERROR;
  const values = rows.flat();
  const width = size ?? 1;
  if (values.length % width !== 0) return VALUE_ERROR;
  return Array.from({ length: values.length / width }, (_, at) => values.slice(at * width, (at + 1) * width));
}

/** Whether the subgroups suit the chart: single values for i-mr, two or more for X̄-R and X̄-S, ranges up to 50. */
function fitsChart(groups: Groups, kind: ChartKind): boolean {
  const size = groups[0]?.length ?? 0;
  if (kind === "i-mr") return size === 1;
  if (kind === "xbar-s") return size >= 2;
  return kind === "xbar-r" ? size >= 2 && size <= LARGEST_RANGE_SIZE : true;
}

/** Single values need two to have a moving range. */
const tooFew = (groups: Groups): boolean => groups[0]?.length === 1 && groups.length < 2;

/** A point's row: its number, then its cells, a number past the largest double #NUM! in its cell and then the flag
 *  too; a centre past it leaves nothing to judge against, so the whole row is #NUM!. */
function pointRow(point: ChartPoint, number: number, kind: ChartKind): CellValue[] {
  const cells = [...point.statistics, ...(kind === "cusum" ? [] : [point.center]), point.lcl, point.ucl];
  if (!Number.isFinite(point.center)) return [number, ...cells.map(() => NUM_ERROR), NUM_ERROR];
  const flag = isFinitePoint(point) ? (point.outside ?? isOutOfControl(point)) : NUM_ERROR;
  return [number, ...cells.map(finiteOrNum), flag];
}

/** The chart's spill, #NUM! when it would not fit on a sheet. */
function chartRows(points: readonly ChartPoint[], firstPoint: number, kind: ChartKind): CellValue[][] | CellValue {
  if (!fitsInSheet(points.length + 1, CHART_HEADER.length)) return NUM_ERROR;
  return [kind === "cusum" ? CUSUM_HEADER : CHART_HEADER, ...points.map((point, at) => pointRow(point, firstPoint + at, kind))];
}

/** The measurements cut into subgroups that suit the chart. */
function measurementArgs(args: string[], context: FunctionContext, rows: Groups, kind: ChartKind): Read<Groups> {
  const size = sizeArg(args, context, SUBGROUP_AT);
  if (isSpreadsheetErrorValue(size)) return size;
  const groups = subgroups(rows, size);
  if (isSpreadsheetErrorValue(groups)) return groups;
  if (!fitsChart(groups, kind)) return NUM_ERROR;
  if (!fitsInSheet(groups.length + (kind === "i-mr" ? 0 : 1), CHART_HEADER.length)) return NUM_ERROR;
  return tooFew(groups) ? DIV_ZERO_ERROR : groups;
}

function measurementAnswer(groups: Groups, kind: ChartKind, part: "chart" | "dispersion"): CellValue[][] | CellValue {
  const charts = measurementCharts(groups, kind);
  if (kind === "cusum" && !charts.hasSpread) return DIV_ZERO_ERROR;
  if (part === "chart" || charts.dispersion === undefined) return chartRows(charts.chart, 1, kind);
  return chartRows(charts.dispersion, groups[0]?.length === 1 ? 2 : 1, kind);
}

/** Each sample's size, one number for all or one per sample: none for c, a whole number for p and np. */
function sampleSizesArg(args: string[], context: FunctionContext, kind: ChartKind, count: number): Read<number[]> {
  if (kind === "c") return isLeftOut(args, SUBGROUP_AT) ? Array.from({ length: count }, () => 1) : VALUE_ERROR;
  if (isLeftOut(args, SUBGROUP_AT)) return VALUE_ERROR;
  const table = matrixArg(args, context, SUBGROUP_AT);
  const sizes = isSpreadsheetErrorValue(table) ? table : table.flat();
  if (isSpreadsheetErrorValue(sizes)) return sizes;
  const each = sizes.length === 1 ? Array.from({ length: count }, () => sizes[0] ?? 0) : sizes;
  if (each.length !== count || (kind === "np" && new Set(each).size > 1)) return VALUE_ERROR;
  return each.every((size) => size > 0 && (kind === "u" || Number.isInteger(size))) ? each : NUM_ERROR;
}

/** The counts as a series of whole numbers not below 0. */
function countsOf(rows: Groups): Read<number[]> {
  if (!isSeries(rows)) return VALUE_ERROR;
  const counts = rows.flat();
  return counts.every((count) => Number.isInteger(count) && count >= 0) ? counts : NUM_ERROR;
}

/** The counts and their sample sizes, a p or np count at most its sample's size and both totals finite. */
function attributeArgs(args: string[], context: FunctionContext, rows: Groups, kind: ChartKind): Read<{ counts: number[]; sizes: number[] }> {
  const counts = countsOf(rows);
  if (isSpreadsheetErrorValue(counts)) return counts;
  if (!Number.isFinite(compensatedSum(counts)) || !fitsInSheet(counts.length + 1, CHART_HEADER.length)) return NUM_ERROR;
  const sizes = sampleSizesArg(args, context, kind, counts.length);
  if (isSpreadsheetErrorValue(sizes)) return sizes;
  const isProportion = kind === "p" || kind === "np";
  const fits = counts.every((count, at) => !isProportion || count <= (sizes[at] ?? 0));
  return fits && Number.isFinite(compensatedSum(sizes)) ? { counts, sizes } : NUM_ERROR;
}

function attributeAnswer({ counts, sizes }: { counts: number[]; sizes: number[] }, kind: ChartKind): CellValue[][] | CellValue {
  return chartRows(attributeChart(counts, sizes, kind), 1, kind);
}

/** CONTROL.CHART's part: "dispersion" only for a chart that has one. */
function partArg(args: string[], context: FunctionContext, kind: ChartKind): Read<"chart" | "dispersion"> {
  const part = wordArg(args, context, PART_AT, PARTS, "chart");
  return part === "dispersion" && !DISPERSION_CHARTS.includes(kind) ? VALUE_ERROR : part;
}

// CONTROL.CHART(values, chart, [subgroup], [part])
const controlChartHandler: FunctionHandler = (args, context) => {
  const rows = numberRows(args, context);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const kind = wordArg(args, context, CHART_AT, CHART_KINDS, "i-mr");
  if (isSpreadsheetErrorValue(kind)) return kind;
  const data = ATTRIBUTE_CHARTS.includes(kind) ? attributeArgs(args, context, rows, kind) : measurementArgs(args, context, rows, kind);
  if (isSpreadsheetErrorValue(data)) return data;
  const part = partArg(args, context, kind);
  if (isSpreadsheetErrorValue(part)) return part;
  return Array.isArray(data) ? measurementAnswer(data, kind, part) : attributeAnswer(data, kind);
};

/** A specification limit that may be left out. */
const limitArg = (args: string[], context: FunctionContext, at: number): Read<number | undefined> =>
  isLeftOut(args, at) ? undefined : numberArg(args, context, at);

/** An index over a σ: #N/A where the side it needs is left out, #DIV/0! without spread, #NUM! past the largest double. */
function indexValue(value: number | undefined, sigma: number): CellValue {
  if (value === undefined) return NA_ERROR;
  if (sigma === 0) return DIV_ZERO_ERROR;
  return Number.isFinite(sigma) ? finiteOrNum(value) : NUM_ERROR;
}

/** The indices for one σ taken in the frame, where within its resolution neither a mean nor a gap rounds away, the two-sided one from the
 *  limits' own width; in the values' own units where a framed value passes the largest double. */
function indicesFor(basis: Capability, sigma: number, lsl: number | undefined, usl: number | undefined): CellValue[] {
  const { frame, mean } = basis;
  const [lower, upper] = [lsl, usl].map((limit) => (limit === undefined ? undefined : framedValue(frame, limit)));
  const inUnits = capabilityIndices(unframed(frame, mean), timesPowerOfTwo(sigma, -frame.shift), lsl, usl);
  const inFrame = capabilityIndices(mean, sigma, lower, upper);
  const width = lsl === undefined || usl === undefined ? Number.NaN : usl - lsl;
  if (Number.isFinite(width)) inFrame[0] = capabilityIndices(0, sigma, 0, timesPowerOfTwo(width, frame.shift))[0];
  return inFrame.map((value, at) => indexValue(value === undefined || Number.isFinite(value) ? value : inUnits[at], sigma));
}

function capabilityRows(groups: Groups, lsl: number | undefined, usl: number | undefined): CellValue[][] {
  const basis = capabilityBasis(groups);
  const { frame, mean, sigmaWithin, sigmaOverall } = basis;
  const shown = [unframed(frame, mean), ...[sigmaWithin, sigmaOverall].map((sigma) => timesPowerOfTwo(sigma, -frame.shift))];
  const values = [...indicesFor(basis, sigmaWithin, lsl, usl), ...indicesFor(basis, sigmaOverall, lsl, usl), ...shown.map(finiteOrNum)];
  return CAPABILITY_NAMES.map((name, at) => [name, values[at] ?? NA_ERROR]);
}

/** CAPABILITY's limits, checked as a pair, then its subgroup size. */
function specification(args: string[], context: FunctionContext): Read<{ lsl?: number; usl?: number; size?: number }> {
  const lsl = limitArg(args, context, LSL_AT);
  if (isSpreadsheetErrorValue(lsl)) return lsl;
  const usl = limitArg(args, context, USL_AT);
  if (isSpreadsheetErrorValue(usl)) return usl;
  if (lsl === undefined && usl === undefined) return VALUE_ERROR;
  if (lsl !== undefined && usl !== undefined && lsl >= usl) return NUM_ERROR;
  const size = sizeArg(args, context, CAPABILITY_SUBGROUP_AT);
  return isSpreadsheetErrorValue(size) ? size : { lsl, usl, size };
}

// CAPABILITY(values, lsl, usl, [subgroup])
const capabilityHandler: FunctionHandler = (args, context) => {
  const rows = numberRows(args, context);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const spec = specification(args, context);
  if (isSpreadsheetErrorValue(spec)) return spec;
  const groups = subgroups(rows, spec.size);
  if (isSpreadsheetErrorValue(groups)) return groups;
  return rows.flat().length < 2 || tooFew(groups) ? DIV_ZERO_ERROR : capabilityRows(groups, spec.lsl, spec.usl);
};

[
  {
    name: "CONTROL.CHART",
    handler: controlChartHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      'A control chart as R\'s qcc draws it, chart one of "i-mr", "xbar-r", "xbar-s", "ewma" (λ 0.2) and "cusum" (k ½, h 5) over measurements (a table with a subgroup per row, or a series cut into subgroups of size subgroup), or "p", "np", "u" (counts, subgroup the sample sizes) and "c" over counts; spills a header and per point its value, centre line, lower and upper limits and whether it lies strictly outside them beyond a rounding tolerance (CUSUM its upper and lower sums in place of value and centre); part "dispersion" the MR, R or S chart (not an Excel function)',
    examples: ['CONTROL.CHART(B2:F26, "xbar-r")', 'CONTROL.CHART(B2:B30, "p", C2:C30)', 'CONTROL.CHART(B2:B50, "i-mr", , "dispersion")'],
  },
  {
    name: "CAPABILITY",
    handler: capabilityHandler,
    minArgs: 3,
    maxArgs: 4,
    description:
      "The process capability indices Cp, Cpl, Cpu and Cpk from σ within subgroups (as CONTROL.CHART estimates it for X̄) and Pp, Ppl, Ppu and Ppk from the overall sample standard deviation, then the mean and both σ; lsl or usl may be left empty for a one-sided specification, Cpk and Ppk then the side given (not an Excel function)",
    examples: ["CAPABILITY(B2:F26, 9.5, 10.5)", "CAPABILITY(B2:B101, , 12, 4)", "CAPABILITY(B2:B100, 9.5, )"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
