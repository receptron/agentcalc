/**
 * MMULT, MINVERSE, MDETERM, MUNIT, FREQUENCY and SUMPRODUCT. A matrix argument is a range, a spilling call's
 * table or one number; any cell that is not a number — a blank, text, a logical value — is #VALUE!,
 * and an error cell is that error. The rules live in matrix-math.ts.
 */

import { functionRegistry, answersTable, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { isSoleRangeReference, isSoleReference } from "../spillCandidate";
import type { CellArray, CellValue } from "../types";
import type { SparseGrid } from "../sparseCells";
import { gridOfTable } from "../sparseProducts";
import { sumOfFilledProducts } from "../filledProducts";
import { determinant, frequencyOverBins, identity, inverse, multiply, NUMPY_VERDICT, sumOfProducts, type Matrix } from "./matrix-math";
import { numberArg, tableArg } from "./table-args";
import { oversizedCells } from "./pairSides";
import { fitsInSheet } from "../cellArray";

/** The matrix an argument holds, or #VALUE! for a cell that is not a number, or the first error cell. */
export function matrixArg(args: string[], context: FunctionContext, index: number): Matrix | SpreadsheetError {
  const arg = requiredArg(context, args, index);
  // A range reaching past the sheet has a blank cell there, so it is its first error or #VALUE!.
  const sparse = isSoleReference(arg) ? context.getSparseRangeValues?.(arg) : null;
  if (sparse) return sparse.values.find(isSpreadsheetErrorValue) ?? VALUE_ERROR;
  const cells = matrixCells(arg, context);
  const firstError = cells.flat().find(isSpreadsheetErrorValue);
  if (firstError) return firstError;
  const numbers = cells.map((row) => row.filter((cell): cell is number => typeof cell === "number"));
  return numbers.every((row, rowIndex) => row.length === (cells[rowIndex]?.length ?? 0)) ? numbers : VALUE_ERROR;
}

/** A matrix argument's cells; a call's blank elements are kept, so a blank cell it answers (TAKE, DROP) is not a number. */
function matrixCells(arg: string, context: FunctionContext): CellValue[][] {
  const readCall = answersTable(arg) ? context.getCalledTableKeepingBlanks : undefined;
  if (readCall) return readCall(arg);
  return context.getRangeGrid ? context.getRangeGrid(arg) : [[context.evaluateFormula(arg)]];
}

/** FREQUENCY's data or bins as cells: a range's or a spilling call's table, or the one value written
 *  (a number or an error; anything else holds no number). */
function frequencyCells(args: string[], context: FunctionContext, index: number): CellValue[] {
  const arg = requiredArg(context, args, index);
  const stored = oversizedCells(arg, context);
  if (stored) return storedFrequencyCells(stored);
  if (isSoleReference(arg) || answersTable(arg)) return context.getRangeValuesKeepingBlanks?.(arg) ?? context.getRangeValues(arg);
  const value = context.evaluateFormula(arg);
  return isSpreadsheetErrorValue(value) || typeof value === "number" ? [value] : [];
}

/** A reference too large to lay out as FREQUENCY reads it: its stored cells, and a blank for the places it leaves out,
 *  so that bins holding only errors among blanks are not read as bins of errors alone. */
const storedFrequencyCells = (stored: SparseGrid): CellValue[] => (stored.values.length < stored.size ? [...stored.values, ""] : [...stored.values]);

/** FREQUENCY's data: its numbers (other cells left out), or its first error. */
function frequencyData(args: string[], context: FunctionContext): number[] | SpreadsheetError {
  const cells = frequencyCells(args, context, 0);
  return cells.find(isSpreadsheetErrorValue) ?? cells.filter((cell): cell is number => typeof cell === "number");
}

const mmultHandler: FunctionHandler = (args, context) => {
  const left = matrixArg(args, context, 0);
  if (isSpreadsheetErrorValue(left)) return left;
  const right = matrixArg(args, context, 1);
  return isSpreadsheetErrorValue(right) ? right : multiply(left, right);
};

const matrixHandler =
  (rule: (matrix: Matrix) => Matrix | number | SpreadsheetError): FunctionHandler =>
  (args, context) => {
    const matrix = matrixArg(args, context, 0);
    return isSpreadsheetErrorValue(matrix) ? matrix : rule(matrix);
  };

const munitHandler: FunctionHandler = (args, context) => {
  const size = numberArg(args, context, 0);
  if (typeof size !== "number") return size;
  const side = Math.trunc(size);
  return side < 1 || !fitsInSheet(side, side) ? VALUE_ERROR : identity(side);
};

const frequencyHandler: FunctionHandler = (args, context) => {
  const values = frequencyData(args, context);
  if (!Array.isArray(values)) return values;
  return frequencyOverBins(values, frequencyCells(args, context, 1)).map((count) => [count]);
};

/** A SUMPRODUCT argument: a range reaching past the sheet read sparsely, else its table. */
function productArg(args: string[], context: FunctionContext, index: number): SparseGrid | CellArray {
  const arg = requiredArg(context, args, index);
  const sparse = isSoleRangeReference(arg) ? context.getSparseRangeValues?.(arg) : rowLocalArg(arg, context);
  return sparse ?? tableArg(args, context, index);
}

/** An argument that is an expression answering a table, read row by row past the sheet when it can be. */
const rowLocalArg = (arg: string, context: FunctionContext): SparseGrid | null => (answersTable(arg) ? (context.getRowLocalExpression?.(arg) ?? null) : null);

const isTable = (read: SparseGrid | CellArray): read is CellArray => Array.isArray(read);

/** SUMPRODUCT. When a range reaches past the sheet, every table is read as its kept places (a table read
 *  whole keeps all of them; one with rows of different lengths has no shape in common, #VALUE!). */
const sumproductHandler: FunctionHandler = (args, context) => {
  const reads = args.map((_, index) => productArg(args, context, index));
  const tables = reads.filter(isTable);
  if (tables.length === reads.length) return sumOfProducts(tables);
  const grids = reads.map((read) => (isTable(read) ? gridOfTable(read) : read));
  return grids.every((grid) => grid !== null) ? sumOfFilledProducts(grids) : VALUE_ERROR;
};

interface MatrixFunction {
  name: string;
  handler: FunctionHandler;
  minArgs: number;
  maxArgs: number;
  description: string;
  examples: string[];
  category: string;
  spills: boolean;
}

const MATRIX_FUNCTIONS: MatrixFunction[] = [
  {
    name: "MMULT",
    handler: mmultHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Returns the matrix product of two ranges; the first's width must be the second's height; spills",
    examples: ["MMULT(A1:B3, D1:E2)"],
    category: "Mathematical",
    spills: true,
  },
  {
    name: "MINVERSE",
    handler: matrixHandler((matrix) => inverse(matrix, NUMPY_VERDICT)),
    minArgs: 1,
    maxArgs: 1,
    description: "Returns the inverse of a square matrix (#NUM! when it has none); spills",
    examples: ["MINVERSE(A1:C3)"],
    category: "Mathematical",
    spills: true,
  },
  {
    name: "MDETERM",
    handler: matrixHandler((matrix) => determinant(matrix, NUMPY_VERDICT)),
    minArgs: 1,
    maxArgs: 1,
    description: "Returns the determinant of a square matrix",
    examples: ["MDETERM(A1:C3)"],
    category: "Mathematical",
    spills: false,
  },
  {
    name: "MUNIT",
    handler: munitHandler,
    minArgs: 1,
    maxArgs: 1,
    description: "Returns the identity matrix of the given size; spills",
    examples: ["MUNIT(3)"],
    category: "Mathematical",
    spills: true,
  },
  {
    name: "FREQUENCY",
    handler: frequencyHandler,
    minArgs: 2,
    maxArgs: 2,
    description: "Counts the values at or below each bin and above the one before it, then those above every bin; spills one column",
    examples: ["FREQUENCY(A2:A100, C2:C5)"],
    category: "Statistical",
    spills: true,
  },
  {
    name: "SUMPRODUCT",
    handler: sumproductHandler,
    minArgs: 1,
    maxArgs: 255,
    description: "Multiplies the cells of tables of one shape position by position and returns the sum; a cell that is not a number counts as 0",
    examples: ["SUMPRODUCT(A2:A9, B2:B9)", "SUMPRODUCT((A2:A9>5)*B2:B9)"],
    category: "Mathematical",
    spills: false,
  },
];

MATRIX_FUNCTIONS.forEach((definition) => functionRegistry.register(definition));
