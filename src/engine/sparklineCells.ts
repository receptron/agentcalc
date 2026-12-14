// The charts SPARKLINE drew, one per formula cell: the last one drawn while calculating the cell,
// kept only where the cell's value is the "" SPARKLINE answers, so a sparkline nested in a formula
// that answers something else (`=LEN(SPARKLINE(A1:A3))`) is not drawn.

import type { SparklineChart } from "./functions/sparklineChart";
import type { CellCoordinates } from "./cellCoordinates";

/** A cell and the chart drawn in it. */
export interface SparklineCell {
  /** The row, 0-based. */
  row: number;
  /** The column, 0-based. */
  col: number;
  /** The chart to draw. */
  chart: SparklineChart;
}

/** A record of the charts drawn, the last per cell. */
export function newSparklineRecord() {
  const drawn = new Map<string, SparklineCell>();
  return {
    draw: (cell: CellCoordinates | undefined, chart: SparklineChart): void => {
      if (cell) drawn.set(`${String(cell.row)},${String(cell.col)}`, { row: cell.row, col: cell.col, chart });
    },
    /** The charts whose cell, in `calculated`, holds "". */
    shown: (calculated: readonly (readonly unknown[])[]): SparklineCell[] => [...drawn.values()].filter(({ row, col }) => calculated[row]?.[col] === ""),
  };
}
