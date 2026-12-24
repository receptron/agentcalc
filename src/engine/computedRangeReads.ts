import { blankElementsAsZero } from "./blankElement";
import { cellsOf, isCellArray, scalarOf } from "./cellArray";
import type { EvaluatorContext } from "./evaluatorContext";
import { calledCriteriaCells } from "./lookupBlankCells";
import { stripOuterParens } from "./outerParens";
import { isBareName, writtenNames } from "./calledText";
import { answersAnew, calledNames } from "./answersAlike";
import { blankedLiterals } from "./percentOperator";
import { answersTable, categoryOf, functionRegistry } from "./registry";
import { randomCallsMade } from "./randomCalls";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellCoordinates } from "./cellCoordinates";
import type { CellArray, FormulaValue } from "./types";

export const DRAWS_A_CHART = "SPARKLINE";

/** Whether an argument's value read ahead may stand for the call's own reading of it: every name written in it
 *  (outside literals) is a reference, a logical or a call `keptCall` permits that answers alike and draws no
 *  chart. A bare name may be a callback the call invokes (`MAP(x,RANDBETWEEN)`), so its value is read again. */
export const keepsValue = (text: string, keptCall: (name: string) => boolean): boolean =>
  writtenNames(text).every((written) => {
    const name = written.name.toUpperCase();
    if (isBareName(written)) return false;
    return written.callOpen === -1 || (keptCall(name) && !answersAnew(name) && name !== DRAWS_A_CHART);
  });

/** Whether a call's value may be kept: a built-in function that reads no formula text from cells, as a database
 *  function's computed criteria do (a criteria cell may draw a chart). */
export const keptCall = (name: string): boolean => {
  const definition = functionRegistry.isBuiltIn(name) ? functionRegistry.get(name) : undefined;
  return definition !== undefined && categoryOf(definition) !== "Database";
};

/** `read` of `text` in `cell`, its value handed to `keep` when it may stand for the call's own reading: not an error,
 *  no random call made while reading it, and every name in it one `keepsValue` permits. */
export function readKeeping(
  text: string,
  read: (text: string) => FormulaValue,
  cell: CellCoordinates | undefined,
  keep: (value: FormulaValue) => void,
): FormulaValue {
  const drawsBefore = randomCallsMade(cell);
  const value = read(text);
  if (!isSpreadsheetErrorValue(value) && randomCallsMade(cell) === drawsBefore && keepsValue(text, keptCall)) keep(value);
  return value;
}

/** The key an argument's kept value is found by: brackets around the whole argument read the same. */
export const keptKey = (text: string): string => stripOuterParens(text.trim()).trim();

// Every whole name in the blanked text, called or bare: the name scanner skips one right after `:` or a digit, and a
// LET may bind a Database function to another name (`LET(SUM,DSUM,SUM(…))`).
const WHOLE_NAME_SOURCE = String.raw`[\p{L}_\\][\p{L}\p{N}_.]*`;
const WHOLE_NAME = new RegExp(WHOLE_NAME_SOURCE, "gu");
// What follows a sheet qualifier written bare, alone or a 3-D span's first sheet (`DSUM!A2`, `DSUM:'My Sheet'!A2`).
const QUALIFIER_END = new RegExp(String.raw`(?::(?:${WHOLE_NAME_SOURCE}|'(?:[^']|'')+'))?!`, "uy");

/** Every whole name in the blanked text but sheet qualifiers, which name a sheet and never a function. */
const namesBeyondSheets = (blanked: string): string[] =>
  [...blanked.matchAll(WHOLE_NAME)].flatMap((match) => {
    QUALIFIER_END.lastIndex = match.index + match[0].length;
    return QUALIFIER_END.test(blanked) ? [] : [match[0]];
  });

/** Whether `name`, written anywhere, may draw a chart or read formula text from cells when calculated. */
const refusesKeeping = (name: string): boolean => {
  const upper = name.toUpperCase();
  return upper === DRAWS_A_CHART || (functionRegistry.isBuiltIn(upper) && !keptCall(upper));
};

/** Whether a call operand's value may stand for the call's own reading of it: it names no chart, which each
 *  calculation draws anew, and calls only built-ins that read no formula text from cells. A draw is kept, as the value
 *  is the one draw the call makes, and so is a bare name, since the operand is calculated whole, never invoked. */
export const keepsOperand = (text: string): boolean => {
  const blanked = blankedLiterals(text);
  return !namesBeyondSheets(blanked).some(refusesKeeping) && calledNames(blanked).every((name) => keptCall(name.toUpperCase()));
};

/** Whether `text` is written exactly once across `args`, inside another argument included. */
const writtenOnce = (args: readonly string[], text: string): boolean => args.join("\u0000").split(text).length === 2;

/** Whether an argument may hand the call a callback (`LAMBDA(…)` or a bare name), whose body the call evaluates
 *  through its own readers, with names written in, so a body may come to read like the operand. */
const mayHandCallback = (arg: string): boolean =>
  writtenNames(arg).some((written) => isBareName(written) || (written.callOpen !== -1 && written.name.toUpperCase() === "LAMBDA"));

/** Keeps a one-cell call operand's value, calculated to decide how the call `name` is lifted, for the call's own
 *  reading of it: only where it is a whole argument (a reading of a larger one never asks for it), its text is written
 *  once in the call (an operand written again, alone or inside another
 *  argument, draws on its own), no other argument may hand a callback, the call is one `keptCall` permits (a Database
 *  function reads criteria formulas through the same readers), its value is no error (the call's own reading reports
 *  the failure behind one), and `keepsOperand` permits it. */
export const operandKeeper =
  (name: string, args: readonly string[], values: Map<string, FormulaValue>) =>
  (text: string, value: FormulaValue): void => {
    const key = keptKey(text);
    const others = args.filter((arg) => keptKey(arg) !== key);
    const lone = isCellArray(value) ? value[0]?.[0] : value;
    if (others.length === args.length || !keptCall(name) || !writtenOnce(args, key) || others.some(mayHandCallback)) return;
    if (!isSpreadsheetErrorValue(lone) && keepsOperand(text)) values.set(key, value);
  };

const grid = (value: FormulaValue): CellArray => (isCellArray(value) ? value : [[value]]);
const rawCells = (value: FormulaValue) => cellsOf(blankElementsAsZero(value));

type Reader<T> = (text: string) => T;

function fromValues(values: ReadonlyMap<string, FormulaValue> | undefined) {
  return <T>(read: Reader<T> | undefined, project: (value: FormulaValue) => T, calledOnly = false) => {
    if (!values || !read) return read;
    return (text: string): T => {
      const value = values.get(keptKey(text));
      return value === undefined || (calledOnly && !answersTable(text)) ? read(text) : project(value);
    };
  };
}

// Only calls that answer tables go through evaluation in the flat range and criteria readers.
// The one-cell table readers need shape information the ordinary evaluation already collapsed.
export function withComputedRanges(context: EvaluatorContext, values: ReadonlyMap<string, FormulaValue>): EvaluatorContext {
  if (!values.size) return context;
  const whole = fromValues(context.evaluateValue && values);
  const kept = fromValues(context.evaluateValue && context.evaluateKeepingBlanks && values);
  return {
    ...context,
    evaluateFormula: (text) => {
      const value = values.get(keptKey(text));
      return value === undefined ? context.evaluateFormula(text) : scalarOf(blankElementsAsZero(value));
    },
    evaluateValue: whole(context.evaluateValue, blankElementsAsZero),
    evaluateKeepingBlanks: kept(context.evaluateKeepingBlanks, (value) => value),
    getCalledTableKeepingBlanks: kept(context.getCalledTableKeepingBlanks, grid),
    getRangeGrid: whole(context.getRangeGrid, (value) => grid(blankElementsAsZero(value))),
    getRangeValuesRaw: whole(context.getRangeValuesRaw, rawCells, true),
    getRangeValuesKeepingBlanks: whole(context.getRangeValuesKeepingBlanks, rawCells, true),
    getCriteriaRangeCells: kept(context.getCriteriaRangeCells, (value) => calledCriteriaCells(cellsOf(value)), true),
  };
}
