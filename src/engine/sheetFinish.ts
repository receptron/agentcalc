/**
 * Calculating an opened sheet itself: every cell walked and calculated, the other sheets' deferred
 * tables settled, and the display pass that formats the answers.
 */
import { formatCellForDisplay } from "./cellFormatting";
import type { DateDecision } from "./dateDisplay";
import { spillAreasOf } from "./spillAreas";
import type { CalculatedSheet, CalculationError, CellValue, FormulaInfo, SpreadsheetCell } from "./types";
import { isObj } from "./guards";
import type { CellPosition, OpenSheet, OpenSheets } from "./openSheetTypes";
import { errorPositionsOf } from "./errorPositions";
import type { newSparklineRecord } from "./sparklineCells";
import type { newPreferredFormatRecord } from "./preferredFormats";
import { isWholeFormatNumberCall } from "./formatNumberCall";
import { formatCodeAt } from "./sheetCellReads";
import type { SpilledCell } from "./sheetSpills";

/** What finishing one opened sheet reads from it. */
interface FinishSources {
  data: SpreadsheetCell[][];
  calculated: CellPosition["cells"][];
  formulas: FormulaInfo[];
  errors: CalculationError[];
  spilledCells: ReadonlyMap<string, SpilledCell>;
  formulaAt: (row: number, col: number) => string | null;
  resolveFormulaCell: (formulaText: string, position: CellPosition) => CellValue;
  sheetName: string;
  preferDDMMYYYY: boolean;
  skipFormatting: boolean;
  opened: OpenSheets;
  self: OpenSheet;
  sparklines: ReturnType<typeof newSparklineRecord>;
  preferredFormats: ReturnType<typeof newPreferredFormatRecord>;
  showsDateFor: DateDecision;
}

/** How the opened sheet `sources` describes is finished. */
export function sheetFinish(sources: FinishSources) {
  const {
    data,
    calculated,
    formulas,
    errors,
    spilledCells,
    formulaAt,
    resolveFormulaCell,
    sheetName,
    preferDDMMYYYY,
    skipFormatting,
    opened,
    self,
    sparklines,
    preferredFormats,
    showsDateFor,
  } = sources;

  /** The format FORMATNUMBER attached to the formula at a cell, where that formula is the one call; else null. */
  const preferredFormatAt = (formula: string, row: number, col: number): string | null =>
    isWholeFormatNumberCall(formula) ? preferredFormats.at(row, col) : null;

  // Compute one cell into its calculated row. A cell not in {v, f} format is
  // left as-is (it is already a plain value).
  const calculateCell = (originalCell: SpreadsheetCell, position: CellPosition): void => {
    // A blank cell a table spilled into holds the spilled value, which copying the cell would erase.
    if (spilledCells.has(`${position.row},${position.col}`)) return;
    if (!isObj(originalCell) || !("v" in originalCell)) return;
    const value = originalCell.v;

    // A plain value is copied through, so range evaluation reads it.
    if (typeof value !== "string" || !value.startsWith("=")) {
      position.cells[position.col] = value;
      return;
    }

    const info: FormulaInfo = {
      cell: { row: position.row, col: position.col },
      formula: value,
      dependencies: [], // not tracked: recalculation follows references as it reads them
      result: 0, // Will be updated below
    };
    formulas.push(info);
    // Route through the protected path so a thrown failure is classified into
    // errors[] instead of escaping this walk, and a cell already resolved via
    // another formula's recursion is read from cache (#2359).
    info.result = resolveFormulaCell(value, position);
    // Store result as-is (formatting will be applied at the end)
    position.cells[position.col] = info.result;
  };

  // Walk every cell of the grid. `calculated` is built as a row-for-row copy of
  // `data` and never resized, so a missing row cannot happen; skipping one keeps
  // the walk total rather than asserting the invariant at each cell.
  const forEachCell = (visit: (originalCell: SpreadsheetCell, position: CellPosition) => void): void => {
    data.forEach((dataRow, row) => {
      const cells = calculated[row];
      if (!cells) return;
      dataRow.forEach((originalCell, col) => visit(originalCell, { cells, row, col }));
    });
  };

  /** A spilled cell is shown as its anchor's formula would show it there: in the cell's own format
   *  where the sheet gives it one, else the anchor's, and as a date when the anchor's formula is one. */
  const formatSpilledCell = ({ row, col, anchor }: SpilledCell, showsDateAt: DateDecision): void => {
    const cells = calculated[row];
    if (!cells) return;
    const formula = formulaAt(anchor.row, anchor.col) ?? "";
    const format = formatCodeAt(data[row]?.[col]) || formatCodeAt(data[anchor.row]?.[anchor.col]);
    const showsDate = showsDateAt(formula, sheetName);
    cells[col] = formatCellForDisplay({ v: formula, f: format }, cells[col], preferDDMMYYYY, showsDate, preferredFormatAt(formula, anchor.row, anchor.col));
  };

  /** The deferred tables of every other sheet opened, until settling one defers no more. */
  const settleOtherSheets = (): void => {
    const others = [...opened.values()].filter((other) => other !== self);
    if (others.map((other) => other.settleDeferredTables()).some(Boolean)) settleOtherSheets();
  };

  const finish = (): CalculatedSheet => {
    // Process all cells and calculate formulas; formatting comes at the end. A formula already
    // evaluated — through another formula, on this sheet or from another — is read back from its
    // cell by resolveFormulaCell, not run again, and is still listed in `formulas`.
    forEachCell(calculateCell);
    settleOtherSheets();

    // Final display-formatting pass: turn raw serials into presentation strings.
    // Skipped when this sheet is computed only to resolve a cross-sheet reference,
    // so the referencing cell reads the underlying value, not a display string.
    const errorPositions = skipFormatting ? undefined : errorPositionsOf(calculated);
    const shownSparklines = skipFormatting ? [] : sparklines.shown(calculated);
    const spills = spillAreasOf(spilledCells.values());
    if (!skipFormatting) {
      forEachCell((originalCell, { cells, row, col }) => {
        const source = isObj(originalCell) && typeof originalCell.v === "string" ? originalCell.v : "";
        const isFormula = source.startsWith("=");
        const showsDate = isFormula && showsDateFor(source, sheetName);
        cells[col] = formatCellForDisplay(originalCell, cells[col], preferDDMMYYYY, showsDate, isFormula ? preferredFormatAt(source, row, col) : null);
      });
      spilledCells.forEach((spilled) => formatSpilledCell(spilled, showsDateFor));
    }

    return {
      name: sheetName,
      data: calculated,
      formulas,
      errors,
      ...(errorPositions ? { errorPositions } : {}),
      ...(shownSparklines.length > 0 ? { sparklines: shownSparklines } : {}),
      ...(spills.length > 0 ? { spills } : {}),
    };
  };
  return { finish };
}
