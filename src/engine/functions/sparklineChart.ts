// What one SPARKLINE chart is: its options as read and the series it draws; sparkline-math.ts reads them.

export const SPARKLINE_CHART_TYPES = ["line", "bar", "column", "winloss"] as const;
/** The chart SPARKLINE draws: `line`, `bar`, `column` or `winloss`. */
export type SparklineChartType = (typeof SPARKLINE_CHART_TYPES)[number];

export const SPARKLINE_COLOR_KEYS = ["color", "color1", "color2", "negcolor", "lowcolor", "highcolor", "firstcolor", "lastcolor", "axiscolor"] as const;
/** A colour option SPARKLINE reads: `color`, `color1`, `color2`, `negcolor`, `lowcolor`, `highcolor`, `firstcolor`, `lastcolor` or `axiscolor`. */
export type SparklineColorKey = (typeof SPARKLINE_COLOR_KEYS)[number];

export const SPARKLINE_NUMBER_KEYS = ["xmin", "xmax", "ymin", "ymax", "max", "linewidth"] as const;
/** A number option SPARKLINE reads: `xmin`, `xmax`, `ymin`, `ymax`, `max` or `linewidth`. */
export type SparklineNumberKey = (typeof SPARKLINE_NUMBER_KEYS)[number];

/** A chart's options as read: every colour already one SVG may carry (sparklineColor.ts). */
export interface SparklineOptions {
  /** The kind of chart. */
  chartType: SparklineChartType;
  /** The colours given, each as an SVG colour. */
  colors: Partial<Record<SparklineColorKey, string>>;
  /** The numbers given. */
  numbers: Partial<Record<SparklineNumberKey, number>>;
  /** Whether the chart runs right to left. */
  rtl: boolean;
  /** Whether the horizontal axis is drawn. */
  axis: boolean;
  /** A blank cell: drawn as 0, or left out. */
  empty: "zero" | "ignore";
  /** A cell that is not a number: drawn as 0, or left out. */
  nan: "convert" | "ignore";
}

/** One chart: what the View draws in the cell. */
export interface SparklineChart {
  /** How to draw it. */
  options: SparklineOptions;
  /** The series, in order. */
  values: number[];
}
