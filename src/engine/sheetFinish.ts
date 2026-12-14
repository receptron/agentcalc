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
  showsDateFor: DateDecision;
}

type CellVisit = (originalCell: SpreadsheetCell, position: CellPosition) => void;

// Walk every cell of the grid. `calculated` is built as a row-for-row copy of
// `data` and never resized, so a missing row cannot happen; skipping one keeps
// the walk total rather than asserting the invariant at each cell.
function forEachCell({ data, calculated }: FinishSources, visit: CellVisit): void {
  data.forEach((dataRow, row) => {
    const cells = calculated[row];
    if (!cells) return;
    dataRow.forEach((originalCell, col) => visit(originalCell, { cells, row, col }));
  });
}

// Compute one cell into its calculated row. A cell not in {v, f} format is
// left as-is (it is already a plain value).
function calculateCell({ spilledCells, formulas, resolveFormulaCell }: FinishSources, originalCell: SpreadsheetCell, position: CellPosition): void {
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
}

/** A spilled cell is shown as its anchor's formula would show it there: in the cell's own format
 *  where the sheet gives it one, else the anchor's, and as a date when the anchor's formula is one. */
function formatSpilledCell(
  { calculated, formulaAt, data, sheetName, preferDDMMYYYY }: FinishSources,
  { row, col, anchor }: SpilledCell,
  showsDateAt: DateDecision,
): void {
  const cells = calculated[row];
  if (!cells) return;
  const formula = formulaAt(anchor.row, anchor.col) ?? "";
  const format = formatCodeAt(data[row]?.[col]) || formatCodeAt(data[anchor.row]?.[anchor.col]);
  const showsDate = showsDateAt(formula, sheetName);
  cells[col] = formatCellForDisplay({ v: formula, f: format }, cells[col], preferDDMMYYYY, showsDate);
}

/** The deferred tables of every other sheet opened, until settling one defers no more. */
function settleOtherSheets(opened: OpenSheets, self: OpenSheet): void {
  const others = [...opened.values()].filter((other) => other !== self);
  if (others.map((other) => other.settleDeferredTables()).some(Boolean)) settleOtherSheets(opened, self);
}

// Final display-formatting pass: turn raw serials into presentation strings.
function formatForDisplay(sources: FinishSources): void {
  const { spilledCells, showsDateFor, sheetName, preferDDMMYYYY } = sources;
  forEachCell(sources, (originalCell, { cells, col }) => {
    const source = isObj(originalCell) && typeof originalCell.v === "string" ? originalCell.v : "";
    const isFormula = source.startsWith("=");
    const showsDate = isFormula && showsDateFor(source, sheetName);
    cells[col] = formatCellForDisplay(originalCell, cells[col], preferDDMMYYYY, showsDate);
  });
  spilledCells.forEach((spilled) => formatSpilledCell(sources, spilled, showsDateFor));
}

/** How the opened sheet `sources` describes is finished. */
export function sheetFinish(sources: FinishSources) {
  const { calculated, formulas, errors, spilledCells, sheetName, skipFormatting, opened, self, sparklines } = sources;

  const finish = (): CalculatedSheet => {
    // Process all cells and calculate formulas; formatting comes at the end. A formula already
    // evaluated — through another formula, on this sheet or from another — is read back from its
    // cell by resolveFormulaCell, not run again, and is still listed in `formulas`.
    forEachCell(sources, (originalCell, position) => calculateCell(sources, originalCell, position));
    settleOtherSheets(opened, self);

    // Skipped when this sheet is computed only to resolve a cross-sheet reference,
    // so the referencing cell reads the underlying value, not a display string.
    const errorPositions = skipFormatting ? undefined : errorPositionsOf(calculated);
    const shownSparklines = skipFormatting ? [] : sparklines.shown(calculated);
    const spills = spillAreasOf(spilledCells.values());
    if (!skipFormatting) formatForDisplay(sources);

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
