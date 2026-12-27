/**
 * OFFSET's base when it is a drawn table (drawnTable.ts: it draws and can answer no reference), in a cell formula
 * permittedOffsetFormula.ts permits: the rewrite ahead of evaluation leaves the call as written, and in the call's turn
 * its base is drawn once and an error it is answers. In any other formula it is read as before.
 */
import { isDrawnTable } from "./drawnTable";
import { isPermittedOffsetFormula } from "./permittedOffsetFormula";
import { functionRegistry } from "./registry";
import { stripOuterParens } from "./outerParens";
import { closingBracket } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";
import { parseFunctionArgs } from "./expressionText";

const cell = { sourcePermitted: false, permitted: false };

/** `run`'s answer with `values` in place of `cell`'s, restored after. */
function withCell<T>(values: Partial<typeof cell>, run: () => T): T {
  const before = { ...cell };
  Object.assign(cell, values);
  try {
    return run();
  } finally {
    Object.assign(cell, before);
  }
}

/** `run`'s answer, for the cell whose formula is written `source` (no `=`), before any rewrite of it. */
export const withinCellSource = <T>(source: string, run: () => T): T => withCell({ sourcePermitted: isPermittedOffsetFormula(source) }, run);

/** `run`'s answer, for the cell formula `formula` as evaluated: such an OFFSET is read in its own turn only where both it
 *  and the cell's written source permit, so no name, table or intersection rewritten ahead changes what was permitted. */
export const withinCellFormula = <T>(formula: string, run: () => T): T =>
  withCell({ permitted: cell.sourcePermitted && isPermittedOffsetFormula(formula) }, run);

/** Whether OFFSET's written `base` is a drawn table, or such an OFFSET call, in a cell formula that permits it. */
export function isDrawingOffsetBase(base: string): boolean {
  if (!cell.permitted) return false;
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
