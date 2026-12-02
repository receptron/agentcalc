/**
 * Database functions: DAVERAGE, DCOUNT, DCOUNTA, DGET, DMAX, DMIN, DPRODUCT, DSTDEV, DSTDEVP, DSUM,
 * DVAR and DVARP, each `(database, field, criteria)`. The rules live in database-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionDefinition, type FunctionHandler } from "../registry";
import { isRangeNumber } from "../numericCoercion";
import { indexToColumn } from "../parser";
import { parseRangeBounds, stripFormulaPrefix } from "../formulaRefs";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { computeAverage, sampleStdev, sampleVariance } from "./statistical-math";
import { populationStdev, populationVariance } from "./analysis-math";
import { shiftRelativeRows } from "./criteriaShift";
import { computedAnswerPasses, criteriaColumn, fieldColumn, matchingRecords, valueTest, type DatabaseRecord, type RecordTest } from "./database-math";

type Read<T> = T | SpreadsheetError;

const DATABASE_ARG = 0;
const FIELD_ARG = 1;
const CRITERIA_ARG = 2;
/** A database or criteria range needs its labels and at least one row below them. */
const MIN_TABLE_ROWS = 2;

/** A database or criteria argument's cells, row by row, or #VALUE! when it has no row below its labels. */
function tableOf(arg: string, context: FunctionContext): Read<CellValue[][]> {
  const grid = context.getRangeGrid?.(arg);
  return grid !== undefined && grid.length >= MIN_TABLE_ROWS ? grid : VALUE_ERROR;
}

/** The formula a criteria cell holds, or null; found only when the criteria is a range reference. */
function criteriaFormula(criteriaArg: string, row: number, column: number, context: FunctionContext): string | null {
  const bounds = parseRangeBounds(criteriaArg.trim());
  if (bounds === null) return null;
  return context.cellFormula?.(`${bounds.sheetPrefix}${indexToColumn(bounds.startCol + column)}${bounds.startRow + row}`) ?? null;
}

/** A computed criteria formula calculated for the record at `index`; a failure lets it through never. */
function computedTest(formula: string, criteriaArg: string, context: FunctionContext): RecordTest {
  const sheetPrefix = parseRangeBounds(criteriaArg.trim())?.sheetPrefix ?? "";
  return (_record, index) => {
    try {
      return computedAnswerPasses(context.evaluateFormula(shiftRelativeRows(stripFormulaPrefix(formula), index, sheetPrefix)));
    } catch {
      return false;
    }
  };
}

interface CriteriaCell {
  label: CellValue;
  value: CellValue;
  row: number;
  column: number;
}

/** The test one criteria cell sets, null for none, or the error it holds. */
function cellTest(cell: CriteriaCell, labels: CellValue[], criteriaArg: string, context: FunctionContext): Read<RecordTest | null> {
  const field = criteriaColumn(labels, cell.label);
  if (field === null) {
    const formula = criteriaFormula(criteriaArg, cell.row, cell.column, context);
    if (formula !== null) return computedTest(formula, criteriaArg, context);
    return cell.value === "" ? null : () => computedAnswerPasses(cell.value);
  }
  const test = valueTest(cell.value, context.preferDDMMYYYY === true);
  if (test === null || isSpreadsheetErrorValue(test)) return test;
  return (record) => test(record[field] ?? "");
}

/** The tests of each criteria row below the labels, or the first error a criteria cell holds. */
function criteriaAlternatives(labels: CellValue[], context: FunctionContext, criteriaArg: string): Read<RecordTest[][]> {
  const criteria = tableOf(criteriaArg, context);
  if (isSpreadsheetErrorValue(criteria)) return criteria;
  const [criteriaLabels = [], ...rows] = criteria;
  const alternatives = rows.map((cells, rowIndex) =>
    cells.map((value, column) => cellTest({ label: criteriaLabels[column] ?? "", value, row: rowIndex + 1, column }, labels, criteriaArg, context)),
  );
  const firstError = alternatives.flat().find(isSpreadsheetErrorValue);
  if (firstError) return firstError;
  return alternatives.map((tests) => tests.filter((test): test is RecordTest => typeof test === "function"));
}

/** The records that meet the criteria, and the field's column (null when it is left out). */
interface Selection {
  records: DatabaseRecord[];
  column: number | null;
}

function selection(args: string[], context: FunctionContext): Read<Selection> {
  const database = tableOf(requiredArg(context, args, DATABASE_ARG), context);
  if (isSpreadsheetErrorValue(database)) return database;
  const [labels = [], ...records] = database;
  const fieldArg = requiredArg(context, args, FIELD_ARG);
  const column = fieldColumn(labels, fieldArg.trim() === "" ? null : context.evaluateFormula(fieldArg));
  if (isSpreadsheetErrorValue(column)) return column;
  const alternatives = criteriaAlternatives(labels, context, requiredArg(context, args, CRITERIA_ARG));
  if (isSpreadsheetErrorValue(alternatives)) return alternatives;
  return { records: matchingRecords(records, alternatives).map((index) => records[index] ?? []), column };
}

/** The field's values in the matching records; #VALUE! when the field is left out. */
function fieldValues(args: string[], context: FunctionContext): Read<CellValue[]> {
  const selected = selection(args, context);
  if (isSpreadsheetErrorValue(selected)) return selected;
  const { records, column } = selected;
  return column === null ? VALUE_ERROR : records.map((record) => record[column] ?? "");
}

/** `rule` over the numbers in the field of the matching records; an error there is the answer. */
const numbersHandler =
  (rule: (numbers: number[]) => FormulaValue): FunctionHandler =>
  (args, context) => {
    const values = fieldValues(args, context);
    if (isSpreadsheetErrorValue(values)) return values;
    const firstError = values.find(isSpreadsheetErrorValue);
    return firstError ?? rule(values.filter(isRangeNumber).map(Number));
  };

/** DCOUNT / DCOUNTA: the field's cells that `counts` (every matching record when the field is left out). */
const countHandler =
  (counts: (value: CellValue) => boolean): FunctionHandler =>
  (args, context) => {
    const selected = selection(args, context);
    if (isSpreadsheetErrorValue(selected)) return selected;
    const { records, column } = selected;
    return column === null ? records.length : records.filter((record) => counts(record[column] ?? "")).length;
  };

/** DGET: the field's one matching value; #VALUE! when none matches, #NUM! when several do. */
const getHandler: FunctionHandler = (args, context) => {
  const values = fieldValues(args, context);
  if (isSpreadsheetErrorValue(values)) return values;
  if (values.length === 0) return VALUE_ERROR;
  return values.length > 1 ? NUM_ERROR : (values[0] ?? "");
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
  definition("DSTDEV", numbersHandler(sampleStdev), "Sample standard deviation of the field over the records that meet the criteria"),
  definition("DSTDEVP", numbersHandler(populationStdev), "Population standard deviation of the field over the records that meet the criteria"),
  definition("DSUM", numbersHandler(sum), "Adds the numbers in the field over the records that meet the criteria"),
  definition("DVAR", numbersHandler(sampleVariance), "Sample variance of the field over the records that meet the criteria"),
  definition("DVARP", numbersHandler(populationVariance), "Population variance of the field over the records that meet the criteria"),
];

DEFINITIONS.forEach((entry) => functionRegistry.register({ ...entry, category: "Database" }));
