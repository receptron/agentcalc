/**
 * OFFSET's base when it is a drawn table (drawnTable.ts: it draws and can answer no reference), in a cell formula
 * permittedOffsetFormula.ts permits: the rewrite ahead of evaluation leaves the call as written, and in the call's turn
 * its base is drawn once and an error it is answers. In any other formula it is read as before.
 */
import { isDrawnTable } from "./drawnTable";
import { functionRegistry } from "./registry";
import { stripOuterParens } from "./outerParens";
import { closingBracket } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";
import { parseFunctionArgs } from "./expressionText";

// Whether each cell formula under evaluation permits it, innermost last. Pushed as one is evaluated and cut back when its
// cell is done, rather than held by a callback or a finally of its own, so a chain of cells costs no more stack than it did.
const permittedCells: boolean[] = [];

/** How many cell formulas are under evaluation: what `leaveCellFormulas` cuts back to once a cell is done. */
export const cellFormulaDepth = (): number => permittedCells.length;

/** Begins a cell formula's evaluation, where such an OFFSET is read in its own turn only if `permitted`. */
export const enterCellFormula = (permitted: boolean): void => {
  permittedCells.push(permitted);
};

/** Ends every cell formula's evaluation begun since `depth`, a thrown one's included. */
export const leaveCellFormulas = (depth: number): void => {
  permittedCells.length = depth;
};

/** Whether OFFSET's written `base` is a drawn table, or such an OFFSET call, in a cell formula that permits it. */
export function isDrawingOffsetBase(base: string): boolean {
  if (permittedCells.at(-1) !== true) return false;
  const inner = stripOuterParens(base.trim()).trim();
  return isDrawnTable(inner, (name) => functionRegistry.isBuiltIn(name)) || isDrawingOffsetCall(inner);
}

const OFFSET_OPEN = /^OFFSET\s*\(/i;
const [FEWEST_ARGUMENTS, MOST_ARGUMENTS] = [3, 5];

/** Whether `text` is one OFFSET call taking its count of arguments whose base is a drawn table: it answers an error,
 *  read before its moves, so a reader may read it, once and in its written turn, as it reads a drawn table. */
export function isDrawingOffsetCall(text: string): boolean {
  const call = text.trim();
  const open = OFFSET_OPEN.exec(call)?.[0].length;
  if (open === undefined || closingBracket(blankedLiterals(call), open - 1) !== call.length - 1) return false;
  const args = parseFunctionArgs(call.slice(open, -1));
  return args.length >= FEWEST_ARGUMENTS && args.length <= MOST_ARGUMENTS && isDrawingOffsetBase(args[0] ?? "");
}
