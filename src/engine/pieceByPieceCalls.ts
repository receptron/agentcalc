/**
 * The calls that evaluate only some of their arguments (IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH) or bind names their
 * arguments use (LET, LAMBDA). A call inside one is read when its piece is evaluated, never ahead: ahead, it would read
 * what a branch not taken reads. Pure: reads literal-blanked formula text.
 */

import { codeUnits } from "./codeUnits";

const PIECE_BY_PIECE_NAMES = ["LET", "LAMBDA", "IF", "IFS", "IFERROR", "IFNA", "CHOOSE", "SWITCH"] as const;
const READ_PIECE_BY_PIECE: ReadonlySet<string> = new Set(PIECE_BY_PIECE_NAMES);
const PIECE_BY_PIECE_CALL = new RegExp(`(?<![\\w.$])(?:${PIECE_BY_PIECE_NAMES.join("|")})\\s*\\(`, "i");
const CALL_NAME_BEFORE = /([A-Za-z_][\w.]*)\s*$/;

/** The names of the calls whose brackets hold position `at` of literal-blanked text, outermost first. */
export function enclosingCalls(blanked: string, at: number): string[] {
  const open: string[] = [];
  codeUnits(blanked.slice(0, at)).forEach((char, index) => {
    if (char === "(") open.push((CALL_NAME_BEFORE.exec(blanked.slice(0, index))?.[1] ?? "").toUpperCase());
    else if (char === ")") open.pop();
  });
  return open;
}

/** Whether a call read piece by piece holds position `at` of literal-blanked text. */
export const insidePieceByPieceCall = (blanked: string, at: number): boolean => enclosingCalls(blanked, at).some((name) => READ_PIECE_BY_PIECE.has(name));

/** Whether literal-blanked text calls one of them anywhere. */
export const holdsPieceByPieceCall = (blanked: string): boolean => PIECE_BY_PIECE_CALL.test(blanked);
