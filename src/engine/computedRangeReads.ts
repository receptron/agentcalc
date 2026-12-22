import { blankElementsAsZero } from "./blankElement";
import { cellsOf, isCellArray, scalarOf } from "./cellArray";
import type { EvaluatorContext } from "./evaluatorContext";
import { calledCriteriaCells } from "./lookupBlankCells";
import { stripOuterParens } from "./outerParens";
import { answersTable } from "./registry";
import type { CellArray, FormulaValue } from "./types";

/** The key an argument's kept value is found by: brackets around the whole argument read the same. */
export const keptKey = (text: string): string => stripOuterParens(text.trim()).trim();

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
