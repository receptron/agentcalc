/** Which names a LET or a LAMBDA's parameters may bind. */

import { isOnExcelGrid } from "./excelGrid";
import { isNameSpelling } from "./nameCharacters";
import { BLANK_ELEMENT_CALL } from "./blankElement";

const CELL_LIKE = /^[A-Za-z]{1,3}\d+$/;
// R1C1 notation with a row or column number, or both letters: RC, R1, C1, R1C, RC1, R1C1. A lone R or C is
// no reference in A1 notation, and Excel binds it (`LAMBDA(r, c, r*c)`).
const R1C1_REFERENCE = /^(?:RC|R\d+C?|R?C\d+|R\d+C\d+)$/i;
const LOGICAL = /^(?:true|false)$/i;

/** The calls the engine writes for a bound name: a value held for it, and a LAMBDA parameter left out. */
export const HELD_VALUE = "LET.VALUE";
export const OMITTED_ARGUMENT = "LAMBDA.OMITTED()";
/** The call the engine writes for a call of a value that is no function. */
export const CALLED_VALUE = "LAMBDA.CALLED";
/** The call the engine writes for a call of a LAMBDA that is handed a LAMBDA, inlined only when it is evaluated. */
export const DEFERRED_CALL = "LAMBDA.APPLY";
export const ENGINE_NAMES: ReadonlySet<string> = new Set([
  HELD_VALUE,
  OMITTED_ARGUMENT.replace("()", ""),
  CALLED_VALUE,
  DEFERRED_CALL,
  BLANK_ELEMENT_CALL.replace("()", ""),
]);
/** Whether `name`, in any case, is one of the calls the engine writes in its own rewriting. */
export const isEngineName = (name: string): boolean => ENGINE_NAMES.has(name.toUpperCase());

/** Whether `name` is a cell reference: A1 notation on Excel's grid (past it, `XYZ1` is a name), or R1C1 notation. */
export const isCellReferenceName = (name: string): boolean => (CELL_LIKE.test(name) && isOnExcelGrid(name)) || R1C1_REFERENCE.test(name);

/** Whether `name` is TRUE or FALSE, in any case. */
export const isLogicalName = (name: string): boolean => LOGICAL.test(name);

/** The form a bound, parameter or defined name is matched in: upper-cased, so `ı1` is matched as `I1`. */
export const matchedForm = (name: string): string => name.toUpperCase();

/** `reads` widened to a name whose matched form it reads: such a name would stand for every written use of that form. */
const asMatched =
  (reads: (name: string) => boolean) =>
  (name: string): boolean =>
    reads(name) || reads(matchedForm(name));

/** Whether `name`, as written or as matched, is a cell reference (`A1`, `ı1`), TRUE or FALSE (`falſe`), or an engine call. */
export const matchesCellReference = asMatched(isCellReferenceName);
export const matchesLogical = asMatched(isLogicalName);
export const matchesEngineName = asMatched(isEngineName);

/** Whether `name` may be bound. Permitted: letters, digits, `_` and `.`, starting with a letter or `_`, whose spelling
 *  neither as written nor as matched is a cell reference, a logical value, or a call the engine writes. */
export const isValidName = (name: string): boolean => isNameSpelling(name) && !matchesCellReference(name) && !matchesLogical(name) && !matchesEngineName(name);
