// What one SPARKLINE chart is: its options as read and the series it draws; sparkline-math.ts reads them.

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
