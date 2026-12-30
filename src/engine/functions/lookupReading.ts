/**
 * How the lookups read their table, its cells and the lookup value, and find an exact match.
 */
import { answersTable, isRangeWithNonReferenceText, rawRangeReader, type FunctionContext } from "../registry";
import { isOneValueArgument } from "./table-args";
import { mayNameReference } from "../rangeArguments";
import { answersAlikeAhead } from "../referenceCalls";
import { isUnion } from "../referenceAreas";
import { parseCriteria, type PatternReading } from "../criteriaMatching";
import { indexToColumn } from "../parser";
import { parseRangeBounds, type RangeBounds } from "../formulaRefs";
import { isSameLookupCell, type LookupCell } from "./lookup-math";
import type { LookupTextRule } from "../lookupTextKey";
import { characterFold } from "../textFold";
import type { CellValue } from "../types";
import { isSoleReference } from "../spillCandidate";
import { scalarOf } from "../cellArray";
import { lookupCellOf, lookupRowsOf } from "../lookupBlankCells";

// Excel reads a lookup's wildcard pattern character by character, XLOOKUP's too, even where every wildcard is escaped.
const LOOKUP_PATTERN_READING: PatternReading = { fold: characterFold, foldsEveryPattern: true };

export const inclusiveRange = (start: number, end: number): number[] => Array.from({ length: Math.max(0, end - start + 1) }, (_, i) => start + i);

/** The table VLOOKUP, HLOOKUP and INDEX read: a reference's bounds and its cells, or the table a
 *  spilling call answers, laid out as if it started at A1. Rows are numbered from 1, columns from 0. */
export interface LookupTable {
  bounds: RangeBounds;
  cellAt: (row: number, col: number) => CellValue;
}

/** A single cell's reference as the range of that one cell (`Sheet2!B1` → `Sheet2!B1:B1`); a range as written. */
function asRange(reference: string): string {
  const trimmed = reference.trim();
  if (trimmed.includes(":") || !isSoleReference(trimmed)) return trimmed;
  return `${trimmed}:${trimmed.slice(trimmed.lastIndexOf("!") + 1)}`;
}

/** A table a call answers (or one value, as a 1×1 table), laid out from A1. */
export function calledTable(grid: CellValue[][]): LookupTable {
  const bounds = { sheetPrefix: "", startRow: 1, startCol: 0, endRow: grid.length, endCol: (grid[0]?.length ?? 1) - 1 };
  return { bounds, cellAt: (row, col) => grid[row - 1]?.[col] ?? "" };
}

export function lookupTable(arg: string, context: FunctionContext, readCall = context.getRangeGrid): LookupTable | null {
  if (answersTable(arg) && readCall) return calledTable(readCall(arg));
  const bounds = parseRangeBounds(asRange(arg));
  return bounds ? { bounds, cellAt: (row, col) => context.getCellValue(`${bounds.sheetPrefix}${indexToColumn(col)}${row}`) } : null;
}

// Read a vertical slice (one column, `startRow`..`endRow`) as VLOOKUP's lookup column.
export const columnValues = (table: LookupTable, col: number, startRow: number, endRow: number): CellValue[] =>
  inclusiveRange(startRow, endRow).map((r) => table.cellAt(r, col));

// Read a horizontal slice (one row, `startCol`..`endCol`) as HLOOKUP's lookup row.
export const rowValues = (table: LookupTable, row: number, startCol: number, endCol: number): CellValue[] =>
  inclusiveRange(startCol, endCol).map((c) => table.cellAt(row, c));

const usesWildcards = (value: LookupCell): value is string => typeof value === "string" && (value.includes("*") || value.includes("?"));

/** The position of an exact match from the first cell (`direction` 1) or the last: a text with `*` or
 *  `?` as a wildcard pattern, read character by character; anything else as `rule` compares values.
 *  A blank cell matches only a blank lookup value. */
export function exactMatchIndex(lookupValue: LookupCell, cells: readonly LookupCell[], direction: 1 | -1, rule: LookupTextRule): number {
  const pattern = usesWildcards(lookupValue) ? parseCriteria(lookupValue, false, LOOKUP_PATTERN_READING) : null;
  const isMatch = (cell: LookupCell): boolean => (pattern ? cell !== null && pattern(cell) : isSameLookupCell(cell, lookupValue, rule));
  return direction === 1 ? cells.findIndex(isMatch) : cells.findLastIndex(isMatch);
}

/** Whether a lookup array is one value and no reference (`1`, `A1+0`, `SUM(A1)`, `IF(A1=1,2)`), which XLOOKUP and XMATCH
 *  search as one cell. An argument left out or a union is none. A choice, LET or reference call the evaluator did not hand
 *  as a reference is one only where it answers alike when calculated again, as an aggregate's pick calculates it. */
export const isOneValueLookupArray = (range: string): boolean =>
  range.trim() !== "" &&
  !isUnion(range.trim()) &&
  isOneValueArgument(range) &&
  !isRangeWithNonReferenceText(range) &&
  (!mayNameReference(range) || answersAlikeAhead(range));

/** The table the call `range` answers; a one value the evaluator read ahead for its error stands for it, as reading it
 *  again would calculate it again, a Database call's draws or a chart included, which the evaluator keeps no value for.
 *  A reading that drew nothing stands for it where another argument is written alike too, as that one reads alike. */
const calledGrid = (context: FunctionContext, range: string, read: (call: string) => CellValue[][]): CellValue[][] =>
  (isOneValueLookupArray(range) ? (context.readAheadTableOf?.(range) ?? context.undrawnReadAheadTableOf?.(range)) : undefined) ?? read(range);

/** Each cell of a range as the lookups read it: a blank cell as null (it matches no 0 and no empty
 *  text), the rest as the raw reader gives them. A table a call answers, or one value as a 1×1 table, has a
 *  blank element as its blank cell. */
export function lookupCells(context: FunctionContext, range: string): readonly LookupCell[] {
  const isCalled = answersTable(range) || isOneValueLookupArray(range);
  if (isCalled && context.getCalledTableKeepingBlanks) return lookupRowsOf(calledGrid(context, range, context.getCalledTableKeepingBlanks)).flat();
  const stored = context.valueOnlyRange?.(range)?.values;
  if (stored) return stored;
  const raw = rawRangeReader(context)(range);
  const keepingBlanks = context.getRangeValuesKeepingBlanks?.(range);
  if (!keepingBlanks || keepingBlanks.length !== raw.length) return raw;
  return raw.map((value, index) => (keepingBlanks[index] === "" && value !== "" ? null : value));
}

/** Whether a lookup value's argument is written empty or is a reference to a blank cell. */
const isBlankLookupValue = (context: FunctionContext, arg: string): boolean => arg.trim() === "" || context.isBlankReference?.(arg) === true;

/** MATCH's, VLOOKUP's, HLOOKUP's and LOOKUP's lookup value: a blank one is the number 0. */
export const classicLookupValue = (context: FunctionContext, arg: string): CellValue => (isBlankLookupValue(context, arg) ? 0 : context.evaluateFormula(arg));

/** An argument's one value, a blank element (blankElement.ts) as the blank cell it stands for (null). */
const lookupValueOf = (context: FunctionContext, arg: string): LookupCell =>
  context.evaluateKeepingBlanks ? lookupCellOf(scalarOf(context.evaluateKeepingBlanks(arg))) : context.evaluateFormula(arg);

/** XLOOKUP's and XMATCH's lookup value: a blank one stays blank (null), which finds a blank cell and not a 0. */
const blankKeepingLookupValue = (context: FunctionContext, arg: string): LookupCell => (isBlankLookupValue(context, arg) ? null : lookupValueOf(context, arg));

/** The position an exact scan of `range` finds, from its index when the range holds stored values
 *  only; undefined to scan (another range, a wildcard text, a logical value, an error). */
const indexedPosition = (context: FunctionContext, range: string, lookupValue: LookupCell, direction: 1 | -1, rule: LookupTextRule): number | undefined =>
  lookupValue === null ? undefined : context.valueOnlyRange?.(range)?.index().position(lookupValue, direction, rule);

export { blankKeepingLookupValue, indexedPosition };
