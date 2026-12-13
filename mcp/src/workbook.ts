import type { SheetData, SourceCell } from "agentcalc";
import { parseAddress, type GridPosition } from "./cellAddress.ts";
import { MAX_FORMULA_LENGTH, MAX_GRID_AREA, MAX_INPUT_CELLS } from "./limits.ts";
import type { CellInput, SheetInput } from "./schemas.ts";
import { ToolInputError } from "./toolInputError.ts";

export interface PlacedCell {
  address: string;
  position: GridPosition;
  value: CellInput;
}

/** A sheet as the engine takes it, with the addresses it was given, in A1 form as the caller wrote them. */
export interface BuiltSheet {
  data: SheetData;
  placed: PlacedCell[];
}

export const isFormula = (value: CellInput): value is string => typeof value === "string" && value.startsWith("=");

export const checkFormulaLength = (formula: string, where: string): void => {
  if (formula.length > MAX_FORMULA_LENGTH) {
    throw new ToolInputError(`The formula ${where} is ${formula.length} characters; the limit is ${MAX_FORMULA_LENGTH}`);
  }
};

const placeCells = (sheet: SheetInput): PlacedCell[] =>
  Object.entries(sheet.cells).map(([written, value]) => {
    const position = parseAddress(written);
    if (isFormula(value)) checkFormulaLength(value, `in ${sheet.name}!${written}`);
    return { address: written.toUpperCase(), position, value };
  });

const rejectRepeatedAddresses = (sheetName: string, placed: PlacedCell[]): void => {
  const seen = new Set<string>();
  placed.forEach(({ address }) => {
    if (seen.has(address)) throw new ToolInputError(`${sheetName}!${address} is given twice (addresses ignore case)`);
    seen.add(address);
  });
};

const gridOf = (placed: readonly PlacedCell[]): SourceCell[][] => {
  const height = placed.reduce((rows, { position }) => Math.max(rows, position.row + 1), 0);
  const grid: SourceCell[][] = Array.from({ length: height }, () => []);
  placed.forEach(({ position, value }) => {
    grid[position.row][position.col] = value;
  });
  return grid.map((row) => Array.from(row, (cell) => cell ?? null));
};

const rejectRepeatedNames = (sheets: readonly SheetInput[]): void => {
  const seen = new Set<string>();
  sheets.forEach(({ name }) => {
    const key = name.toUpperCase();
    if (seen.has(key)) throw new ToolInputError(`Two sheets are named "${name}" (sheet names ignore case)`);
    seen.add(key);
  });
};

const rejectTooManyCells = (sheets: readonly SheetInput[], addedCells: number): void => {
  const count = sheets.reduce((total, sheet) => total + Object.keys(sheet.cells).length, 0) - addedCells;
  if (count > MAX_INPUT_CELLS) throw new ToolInputError(`${count} cells were given; the limit is ${MAX_INPUT_CELLS} across all sheets`);
};

const buildSheet = (sheet: SheetInput): BuiltSheet => {
  const placed = placeCells(sheet);
  rejectRepeatedAddresses(sheet.name, placed);
  return { data: { name: sheet.name, data: gridOf(placed) }, placed };
};

// Sparse addresses (ALL1, ALL2, …) would make a few cells cost a dense grid.
const rejectTooLargeGrid = (built: readonly BuiltSheet[]): void => {
  const area = built.reduce((total, { data }) => data.data.reduce((sheetTotal, row) => sheetTotal + row.length, total), 0);
  if (area > MAX_GRID_AREA) {
    throw new ToolInputError(`The cells span ${area} grid cells, blanks between them included; the limit is ${MAX_GRID_AREA}. Place them closer to A1`);
  }
};

/** The engine's workbook for `sheets`, after every check a schema cannot express; `addedCells` are the server's own, not counted against the caller's limit. */
export const buildWorkbook = (sheets: readonly SheetInput[], addedCells = 0): BuiltSheet[] => {
  rejectRepeatedNames(sheets);
  rejectTooManyCells(sheets, addedCells);
  const built = sheets.map(buildSheet);
  rejectTooLargeGrid(built);
  return built;
};
