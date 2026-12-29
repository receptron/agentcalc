/**
 * Database functions: DAVERAGE, DCOUNT, DCOUNTA, DGET, DMAX, DMIN, DPRODUCT, DSTDEV, DSTDEVP, DSUM,
 * DVAR and DVARP, each `(database, field, criteria)`. The rules live in database-math.ts.
 */

import { answersTable, functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isRangeNumber } from "../numericCoercion";
import { indexToColumn } from "../parser";
import { parseRangeBounds, stripFormulaPrefix } from "../formulaRefs";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { computeAverage } from "./statistical-math";
import { worksheetSampleStdev, worksheetSampleVariance, worksheetPopulationStdev, worksheetPopulationVariance } from "./worksheet-spread-math";
import { shiftRelativeRows } from "./criteriaShift";
import { unlessReentered } from "./reentryGuard";
import { computedAnswerPasses, criteriaColumn, fieldColumn, matchingRecords, valueTest, type DatabaseRecord, type RecordTest } from "./database-math";
import { blankRecordsMeeting, denseDatabase, everyRecord, sparseCriteria, sparseDatabase, type DatabaseTable } from "./databaseTables";
import { isSoleReference } from "../spillCandidate";
import { readThroughReference } from "./referencedError";
import { rowCountOf } from "../sparseRows";
import type { SparseGrid } from "../sparseCells";
import { blankElementRead } from "../blankElement";
import { caughtMissingSheetAreas } from "../caughtMissingReferences";
import { sheetNameMatching } from "../sheetNames";

type Read<T> = T | SpreadsheetError;

const DATABASE_ARG = 0;
const FIELD_ARG = 1;
const CRITERIA_ARG = 2;
/** A database or criteria range needs its labels and at least one row below them. */
const MIN_TABLE_ROWS = 2;

/** A database or criteria argument's cells, row by row: a call's blank elements as the blank cells a reference reads as "". */
function gridOf(arg: string, context: FunctionContext): CellValue[][] | undefined {
  const kept = answersTable(arg) ? context.getCalledTableKeepingBlanks?.(arg) : undefined;
  return kept?.map((row) => row.map((value) => blankElementRead(value, "text"))) ?? context.getRangeGrid?.(arg);
}

/** A database or criteria argument's cells, row by row, or #VALUE! when it has no row below its labels. */
function tableOf(arg: string, context: FunctionContext): Read<CellValue[][]> {
  const grid = gridOf(arg, context);
  return grid !== undefined && grid.length >= MIN_TABLE_ROWS ? grid : VALUE_ERROR;
}

/** A reference reaching past the sheet, read without its blank cells there; null for any other argument. */
const sparseOf = (arg: string, context: FunctionContext): SparseGrid | null => (isSoleReference(arg) ? (context.getSparseRangeValues?.(arg) ?? null) : null);

/** The database argument as a table, or #VALUE! when it has no record row. */
function databaseOf(arg: string, context: FunctionContext): Read<DatabaseTable> {
  const sparse = sparseOf(arg, context);
  if (sparse) return rowCountOf(sparse) >= MIN_TABLE_ROWS ? sparseDatabase(sparse) : VALUE_ERROR;
  const grid = tableOf(arg, context);
  return isSpreadsheetErrorValue(grid) ? grid : denseDatabase(grid);
}

/** The criteria argument's cells row by row, or #VALUE! when it has no row below its labels. */
function criteriaTableOf(arg: string, context: FunctionContext): Read<CellValue[][]> {
  const sparse = sparseOf(arg, context);
  if (!sparse) return tableOf(arg, context);
  return rowCountOf(sparse) >= MIN_TABLE_ROWS ? sparseCriteria(sparse) : VALUE_ERROR;
}

interface CriteriaCell {
  label: CellValue;
  value: CellValue;
  row: number;
  column: number;
}

/** A criteria cell's reference, on the sheet the criteria argument names; null when the criteria is no range reference. */
function criteriaCellRef(criteriaArg: string, row: number, column: number): string | null {
  const bounds = parseRangeBounds(criteriaArg.trim());
  return bounds === null ? null : `${bounds.sheetPrefix}${indexToColumn(bounds.startCol + column)}${bounds.startRow + row}`;
}

/** The formula a criteria cell holds, or null; found only when the criteria is a range reference. */
function criteriaFormula(criteriaArg: string, row: number, column: number, context: FunctionContext): string | null {
  const ref = criteriaCellRef(criteriaArg, row, column);
  return ref === null ? null : (context.cellFormula?.(ref) ?? null);
}

/** The criteria cells whose formula is being calculated for a record, by `criteriaCellKey`. */
const criteriaCellsBeingCalculated = new Set<string>();

/** A criteria cell across the workbook, as written: a reference without a sheet is on the calculating
 *  cell's. Another spelling of the same cell costs one more level before the same text meets itself. */
const criteriaCellKey = (ref: string, context: FunctionContext): string => (ref.includes("!") ? ref : `${context.currentSheet ?? ""}!${ref}`);

/** How each record's shifted criteria `formula` is read: on missing sheets' shadows where IFERROR catches their cells,
 *  unless a record's shift moves such a cell, which may then lie past the shadow's cells; as written then. */
function criteriaRead(formula: string, sheetPrefix: string, context: FunctionContext): (shifted: string) => string {
  const read = context.shadowReading?.read;
  if (read === undefined) return (shifted) => shifted;
  const isSheet = (name: string): boolean => sheetNameMatching(context.sheetNames ?? [], name) !== null;
  const caughtAreas = (text: string): string => JSON.stringify(caughtMissingSheetAreas(text, isSheet));
  return caughtAreas(formula) === caughtAreas(shiftRelativeRows(formula, 1, sheetPrefix)) ? read : (shifted) => shifted;
}

/** A computed criteria formula calculated for the record at `index`; a failure lets it through never.
 *  Reached again while it is being calculated, it is a circular read, which reads 0. */
function computedTest(formula: string, cell: CriteriaCell, criteriaArg: string, context: FunctionContext): RecordTest {
  const sheetPrefix = parseRangeBounds(criteriaArg.trim())?.sheetPrefix ?? "";
  const key = criteriaCellKey(criteriaCellRef(criteriaArg, cell.row, cell.column) ?? "", context);
  const written = stripFormulaPrefix(formula);
  const read = criteriaRead(written, sheetPrefix, context);
  const calculate = (index: number): boolean => computedAnswerPasses(context.evaluateFormula(read(shiftRelativeRows(written, index, sheetPrefix))));
  return (_record, index) => {
    try {
      return unlessReentered(
        criteriaCellsBeingCalculated,
        key,
        () => calculate(index),
        () => false,
      );
    } catch {
      return false;
    }
  };
}

/** The test one criteria cell sets, or null for none. */
function cellTest(cell: CriteriaCell, labels: CellValue[], criteriaArg: string, context: FunctionContext): RecordTest | null {
  const field = criteriaColumn(labels, cell.label);
  if (field === null) {
    const formula = criteriaFormula(criteriaArg, cell.row, cell.column, context);
    if (formula !== null) return computedTest(formula, cell, criteriaArg, context);
    return cell.value === "" ? null : () => computedAnswerPasses(cell.value);
  }
  const test = valueTest(cell.value, context);
  return test === null ? null : (record) => test(record[field] ?? "");
}

/** The criteria cells below the labels, each with its label and place. */
const criteriaCells = ([criteriaLabels = [], ...rows]: CellValue[][]): CriteriaCell[][] =>
  rows.map((cells, rowIndex) => cells.map((value, column) => ({ label: criteriaLabels[column] ?? "", value, row: rowIndex + 1, column })));

/** The tests of each criteria row below the labels, and whether any is computed (it depends on the
 *  record's place); or the criteria argument's own error. */
function criteriaAlternatives(labels: CellValue[], context: FunctionContext, criteriaArg: string): Read<CriteriaTests> {
  const criteria = criteriaTableOf(criteriaArg, context);
  if (isSpreadsheetErrorValue(criteria)) return criteria;
  const cells = criteriaCells(criteria);
  const alternatives = cells.map((row) => row.map((cell) => cellTest(cell, labels, criteriaArg, context)));
  const hasComputed = (): boolean =>
    cells.flat().some((cell) => criteriaColumn(labels, cell.label) === null && criteriaFormula(criteriaArg, cell.row, cell.column, context) !== null);
  return { alternatives: alternatives.map((tests) => tests.filter((test): test is RecordTest => test !== null)), hasComputed };
}

interface CriteriaTests {
  alternatives: RecordTest[][];
  /** Whether a test is a computed criteria, asked only when blank records go unlisted. */
  hasComputed: () => boolean;
}

/** The records that meet the criteria, the field's column (null when it is left out), and how many
 *  blank records meet them besides, unlisted. */
interface Selection {
  records: DatabaseRecord[];
  column: number | null;
  blankMatches: number;
}

/** The matching records: a computed criteria is tested on every record, blank ones included. */
function selected(database: DatabaseTable, column: number | null, { alternatives, hasComputed }: CriteriaTests): Selection {
  const listed = database.blankRecords > 0 && hasComputed() ? { ...database, records: everyRecord(database), blankRecords: 0 } : database;
  const records = matchingRecords(listed.records, alternatives).map((index) => listed.records[index] ?? []);
  return { records, column, blankMatches: blankRecordsMeeting(listed, alternatives) };
}

/** The field argument's value, null when it is left out: a reference to a cell holding an error is
 *  #VALUE! (`DSUM(A1:B3,F1,D1:D2)` with F1 `=1/0`), an error calculated in place is itself. */
const fieldOf = (arg: string, context: FunctionContext): CellValue | null =>
  arg.trim() === "" ? null : readThroughReference(context.evaluateFormula(arg), isSoleReference(arg), VALUE_ERROR);

function selection(args: string[], context: FunctionContext): Read<Selection> {
  const database = databaseOf(requiredArg(context, args, DATABASE_ARG), context);
  if (isSpreadsheetErrorValue(database)) return database;
  const column = fieldColumn(database.labels, fieldOf(requiredArg(context, args, FIELD_ARG), context));
  if (isSpreadsheetErrorValue(column)) return column;
  const criteria = criteriaAlternatives(database.labels, context, requiredArg(context, args, CRITERIA_ARG));
  return isSpreadsheetErrorValue(criteria) ? criteria : selected(database, column, criteria);
}

/** The field's values in the matching records listed, and how many matching blank records add a
 *  blank value besides; #VALUE! when the field is left out. */
function fieldValues(args: string[], context: FunctionContext): Read<{ values: CellValue[]; blankMatches: number }> {
  const chosen = selection(args, context);
  if (isSpreadsheetErrorValue(chosen)) return chosen;
  const { records, column, blankMatches } = chosen;
  return column === null ? VALUE_ERROR : { values: records.map((record) => record[column] ?? ""), blankMatches };
}

/** `rule` over the numbers in the field of the matching records; an error there is the answer. */
const numbersHandler =
  (rule: (numbers: number[]) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const field = fieldValues(args, context);
    if (isSpreadsheetErrorValue(field)) return field;
    const firstError = field.values.find(isSpreadsheetErrorValue);
    return firstError ?? rule(field.values.filter(isRangeNumber).map(Number));
  };

/** DCOUNT / DCOUNTA: the field's cells that `counts` (every matching record when the field is left out). */
const countHandler =
  (counts: (value: CellValue) => boolean): FunctionHandler =>
  (args, context) => {
    const chosen = selection(args, context);
    if (isSpreadsheetErrorValue(chosen)) return chosen;
    const { records, column, blankMatches } = chosen;
    return column === null ? records.length + blankMatches : records.filter((record) => counts(record[column] ?? "")).length;
  };

/** DGET: the field's one matching value; #VALUE! when none matches, #NUM! when several do. */
const getHandler: FunctionHandler = (args, context) => {
  const field = fieldValues(args, context);
  if (isSpreadsheetErrorValue(field)) return field;
  const matches = field.values.length + field.blankMatches;
  if (matches === 0) return VALUE_ERROR;
  return matches > 1 ? NUM_ERROR : (field.values[0] ?? "");
};

const sum = (numbers: number[]): number => numbers.reduce((total, value) => total + value, 0);
const product = (numbers: number[]): number => (numbers.length === 0 ? 0 : numbers.reduce((total, value) => total * value, 1));
const extreme =
  (pick: (left: number, right: number) => number) =>
  (numbers: number[]): number =>
    numbers.length === 0 ? 0 : numbers.reduce((best, value) => pick(best, value));

const DATABASE_SIGNATURE = "(database, field, criteria)";

const definition = (name: string, handler: FunctionHandler, description: string): FunctionDefinition => ({
  name,
  handler,
  minArgs: 3,
  maxArgs: 3,
  description: `${description} ${DATABASE_SIGNATURE}`,
  examples: [`${name}(A1:E7, "Profit", G1:H2)`],
});

const DEFINITIONS: FunctionDefinition[] = [
  definition("DAVERAGE", numbersHandler(computeAverage), "Averages the field over the records that meet the criteria"),
  definition("DCOUNT", countHandler(isRangeNumber), "Counts the numbers in the field over the records that meet the criteria"),
  definition(
    "DCOUNTA",
    countHandler((value) => value !== ""),
    "Counts the non-blank cells in the field over the records that meet the criteria",
  ),
  definition("DGET", getHandler, "Returns the field of the one record that meets the criteria"),
  definition("DMAX", numbersHandler(extreme(Math.max)), "Returns the largest number in the field over the records that meet the criteria"),
  definition("DMIN", numbersHandler(extreme(Math.min)), "Returns the smallest number in the field over the records that meet the criteria"),
  definition("DPRODUCT", numbersHandler(product), "Multiplies the numbers in the field over the records that meet the criteria"),
  definition("DSTDEV", numbersHandler(worksheetSampleStdev), "Sample standard deviation of the field over the records that meet the criteria"),
  definition("DSTDEVP", numbersHandler(worksheetPopulationStdev), "Population standard deviation of the field over the records that meet the criteria"),
  definition("DSUM", numbersHandler(sum), "Adds the numbers in the field over the records that meet the criteria"),
  definition("DVAR", numbersHandler(worksheetSampleVariance), "Sample variance of the field over the records that meet the criteria"),
  definition("DVARP", numbersHandler(worksheetPopulationVariance), "Population variance of the field over the records that meet the criteria"),
];

DEFINITIONS.forEach((entry) => functionRegistry.register({ ...entry, category: "Database" }));
