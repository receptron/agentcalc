/**
 * Excel's spill range operator: `A1#` is the range A1's table spills into, written as the call
 * ANCHORARRAY(A1) it stands for. The operand is whatever ends right before the `#`: a reference
 * (`Sheet2!A1#`), a name a LET binds (`x#`), a bracketed group or a call (`OFFSET(A1,1,0)#`).
 * A `#` that starts an error value (`#REF!`, `Sheet1!#REF!`) follows no such operand and is left alone.
 */

import { endOfStringLiteral } from "./expressionText";
import { percentOperandStart } from "./percentOperator";
import { internalLiterals } from "./stringLiterals";
import { WORD_CHARACTERS } from "./nameCharacters";

const SPILL_CALL = "ANCHORARRAY";
// What a spilled reference's operand ends on: a name or reference character, or a closing bracket.
const OPERAND_END = new RegExp(String.raw`[${WORD_CHARACTERS}$)]$`, "u");

/** `text` with the operand it ends on as the anchor of an ANCHORARRAY call, or null when no operand ends there. */
function withSpillApplied(text: string): string | null {
  if (!OPERAND_END.test(text)) return null;
  const start = percentOperandStart(text);
  return start === -1 ? null : `${text.slice(0, start)}${SPILL_CALL}(${text.slice(start)})`;
}

/** `formula` with every spilled range reference (`A1#`) outside a string literal written as the
 *  ANCHORARRAY call it stands for. A formula holding none is answered as it is. */
export function withSpillReferencesAsCalls(formula: string): string {
  if (!formula.includes("#")) return formula;
  const pieces: string[] = [];
  const cursor = { at: 0 };
  while (cursor.at < formula.length) {
    const char = formula[cursor.at] ?? "";
    const end = char === '"' || char === "'" ? endOfStringLiteral(formula, cursor.at) : cursor.at + 1;
    const applied = char === "#" ? withSpillApplied(pieces.join("")) : null;
    if (applied === null) pieces.push(formula.slice(cursor.at, end));
    else pieces.splice(0, pieces.length, applied);
    cursor.at = end;
  }
  return pieces.join("");
}

/** A formula as written in a cell, read for whether it may answer a table: one holding a spilled range
 *  reference with it written as its ANCHORARRAY call, its literals in the evaluator's form; any other as written. */
export const spillCandidateText = (written: string): string => (written.includes("#") ? withSpillReferencesAsCalls(internalLiterals(written)) : written);
