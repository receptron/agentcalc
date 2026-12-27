/**
 * OFFSET's base when it is a drawn table (drawnTable.ts: it draws and can answer no reference): read ahead of the call it
 * names no reference, though in the call's turn its value is drawn once and an error it is answers. Reference calls are
 * resolved ahead of a formula's evaluation in a scope this module tracks, so the base is drawn only in that turn.
 */
import { isDrawnTable } from "./drawnTable";
import { functionRegistry } from "./registry";
import { stripOuterParens } from "./outerParens";
import { closingBracket } from "./referenceCalls";
import { blankedLiterals } from "./percentOperator";
import { parseFunctionArgs } from "./expressionText";
import { evaluatesAlike } from "./answersAlike";

const ahead = { depth: 0 };

/** `run`'s answer, with reference calls read inside it read ahead of their turn. */
export function resolvingAhead<T>(run: () => T): T {
  ahead.depth += 1;
  try {
    return run();
  } finally {
    ahead.depth -= 1;
  }
}

/** Whether reference calls are being read ahead of their turn. */
export const isResolvingAhead = (): boolean => ahead.depth > 0;

/** Whether OFFSET's written `base` is a drawn table. */
export const isDrawingOffsetBase = (base: string): boolean => isDrawnTable(stripOuterParens(base.trim()).trim(), (name) => functionRegistry.isBuiltIn(name));

const OFFSET_OPEN = /^OFFSET\s*\(/i;
const [FEWEST_ARGUMENTS, MOST_ARGUMENTS] = [3, 5];

/** Whether `text` is one OFFSET call whose base is a drawn table and whose other arguments answer alike: whatever it
 *  draws, it answers an error, so a reader may read it, once and in its written turn, as it reads a drawn table. */
export function isDrawingOffsetCall(text: string): boolean {
  const call = text.trim();
  const open = OFFSET_OPEN.exec(call)?.[0].length;
  if (open === undefined || closingBracket(blankedLiterals(call), open - 1) !== call.length - 1) return false;
  const [base = "", ...moves] = parseFunctionArgs(call.slice(open, -1));
  const counted = moves.length + 1 >= FEWEST_ARGUMENTS && moves.length + 1 <= MOST_ARGUMENTS;
  return counted && isDrawingOffsetBase(base) && moves.every((move) => evaluatesAlike(move, (name) => functionRegistry.isBuiltIn(name)));
}
