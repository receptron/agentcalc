/**
 * SPARKLINE's rules, from Google Sheets: the options table (rows of name and value) and the
 * series the data gives. Drawing it is the View's business (vue/sparklineSvg.ts); the cell's
 * value is "", since the cell shows a picture and no text.
 */

import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellArray, CellValue } from "../types";
import { sparklineColor } from "./sparklineColor";

export const SPARKLINE_CHART_TYPES = ["line", "bar", "column", "winloss"] as const;
export type SparklineChartType = (typeof SPARKLINE_CHART_TYPES)[number];

export const SPARKLINE_COLOR_KEYS = ["color", "color1", "color2", "negcolor", "lowcolor", "highcolor", "firstcolor", "lastcolor", "axiscolor"] as const;
export type SparklineColorKey = (typeof SPARKLINE_COLOR_KEYS)[number];

export const SPARKLINE_NUMBER_KEYS = ["xmin", "xmax", "ymin", "ymax", "max", "linewidth"] as const;
export type SparklineNumberKey = (typeof SPARKLINE_NUMBER_KEYS)[number];

/** A chart's options as read: every colour already one SVG may carry (sparklineColor.ts). */
export interface SparklineOptions {
  chartType: SparklineChartType;
  colors: Partial<Record<SparklineColorKey, string>>;
  numbers: Partial<Record<SparklineNumberKey, number>>;
  rtl: boolean;
  axis: boolean;
  /** A blank cell: drawn as 0, or left out. */
  empty: "zero" | "ignore";
  /** A cell that is not a number: drawn as 0, or left out. */
  nan: "convert" | "ignore";
}

/** One chart: what the View draws in the cell. */
export interface SparklineChart {
  options: SparklineOptions;
  values: number[];
}

export const DEFAULT_SPARKLINE_OPTIONS: SparklineOptions = {
  chartType: "line",
  colors: {},
  numbers: {},
  rtl: false,
  axis: false,
  empty: "ignore",
  nan: "ignore",
};

const OPTION_COLUMNS = 2;

const isMember = <T extends string>(members: readonly T[], name: string): name is T => members.some((member) => member === name);

const textOf = (value: CellValue): string | null => (typeof value === "string" ? value.trim().toLowerCase() : null);

function numberOf(value: CellValue): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  const text = textOf(value);
  const parsed = text === null || text === "" ? Number.NaN : Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function flagOf(value: CellValue): boolean | null {
  if (typeof value === "boolean") return value;
  const text = textOf(value);
  return text === "true" ? true : text === "false" ? false : null;
}

/** The options with `name` set from `value`; a value the option cannot use leaves its default. */
function withOption(options: SparklineOptions, name: string, value: CellValue): SparklineOptions | SpreadsheetError {
  if (name === "charttype") {
    const chartType = textOf(value) ?? "";
    return isMember(SPARKLINE_CHART_TYPES, chartType) ? { ...options, chartType } : VALUE_ERROR;
  }
  if (isMember(SPARKLINE_COLOR_KEYS, name)) {
    const color = sparklineColor(value);
    return color === null ? options : { ...options, colors: { ...options.colors, [name]: color } };
  }
  if (isMember(SPARKLINE_NUMBER_KEYS, name)) {
    const number = numberOf(value);
    return number === null ? options : { ...options, numbers: { ...options.numbers, [name]: number } };
  }
  return withChoice(options, name, value);
}

/** The flag and keyword options; any other name is not one Google reads, and is ignored. */
function withChoice(options: SparklineOptions, name: string, value: CellValue): SparklineOptions {
  if (name === "rtl" || name === "axis") {
    const flag = flagOf(value);
    return flag === null ? options : { ...options, [name]: flag };
  }
  const choice = textOf(value);
  if (name === "empty" && (choice === "zero" || choice === "ignore")) return { ...options, empty: choice };
  if (name === "nan" && (choice === "convert" || choice === "ignore")) return { ...options, nan: choice };
  return options;
}

/** The options a table gives, read top to bottom: two columns, name then value. An error in either
 *  is the answer; so is a table of another width, or a chart type Google does not draw. */
export function sparklineOptions(table: CellArray): SparklineOptions | SpreadsheetError {
  if (table.some((row) => row.length !== OPTION_COLUMNS)) return VALUE_ERROR;
  return table.reduce<SparklineOptions | SpreadsheetError>((options, [name = "", value = ""]) => {
    if (isSpreadsheetErrorValue(options)) return options;
    if (isSpreadsheetErrorValue(name)) return name;
    if (isSpreadsheetErrorValue(value)) return value;
    const key = textOf(name);
    return key === null || key === "" ? options : withOption(options, key, value);
  }, DEFAULT_SPARKLINE_OPTIONS);
}

/** Whether the data cell at (row, col) is blank: a reference's cell holding nothing, not a formula answering "". */
export type BlankCell = (row: number, col: number) => boolean;

/** The number a data cell is drawn as, or null where it is left out. */
function pointOf(cell: CellValue, blank: boolean, options: SparklineOptions): number | null {
  if (typeof cell === "number") return Number.isFinite(cell) ? cell : null;
  if (blank) return options.empty === "zero" ? 0 : null;
  return options.nan === "convert" ? 0 : null;
}

/** The series the data draws, read row by row. */
export const sparklineValues = (data: CellArray, options: SparklineOptions, isBlank: BlankCell): number[] =>
  data.flatMap((cells, row) =>
    cells.flatMap((cell, col) => {
      const point = pointOf(cell, cell === "" && isBlank(row, col), options);
      return point === null ? [] : [point];
    }),
  );
