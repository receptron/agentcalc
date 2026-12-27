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

const cell = { permitted: false };

/** `run`'s answer, for the cell formula `formula` (`asWritten`: no name or table stood for other text in it): such an
 *  OFFSET is read in its own turn only where it permits. */
export function withinCellFormula<T>(formula: string, asWritten: boolean, run: () => T): T {
  const before = cell.permitted;
  cell.permitted = asWritten && isPermittedOffsetFormula(formula);
  try {
    return run();
  } finally {
    cell.permitted = before;
  }
}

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
