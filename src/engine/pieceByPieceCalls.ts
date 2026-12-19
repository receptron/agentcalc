/**
 * The calls that evaluate only some of their arguments (IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH) or bind names their
 * arguments use (LET, LAMBDA). A call inside one is read when its piece is evaluated, never ahead: ahead, it would read
 * what a branch not taken reads. Pure: reads literal-blanked formula text.
 */

import { codeUnits } from "./codeUnits";
import { DEFERRED_CALL } from "./boundNames";

const PIECE_BY_PIECE_NAMES = ["LET", "LAMBDA", "IF", "IFS", "IFERROR", "IFNA", "CHOOSE", "SWITCH"] as const;
const READ_PIECE_BY_PIECE: ReadonlySet<string> = new Set(PIECE_BY_PIECE_NAMES);
const NAMES_PIECE_BY_PIECE_CALL = new RegExp(`\\b(?:${PIECE_BY_PIECE_NAMES.join("|")})\\s*\\(`, "i");
const CALL_NAME_BEFORE = /([A-Za-z_][\w.]*)\s*$/;

// Calls whose every argument is read only when needed, and the one argument others read only when needed: FILTER's
// if_empty and XLOOKUP's if_not_found, both counted from 0.
const HOLDS_EVERY_ARGUMENT: ReadonlySet<string> = new Set([...PIECE_BY_PIECE_NAMES, DEFERRED_CALL]);
const ARGUMENT_READ_WHEN_NEEDED: ReadonlyMap<string, number> = new Map([
  ["FILTER", 2],
  ["XLOOKUP", 3],
]);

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

/** Whether literal-blanked text names one of them anywhere. */
export const namesPieceByPieceCall = (blanked: string): boolean => NAMES_PIECE_BY_PIECE_CALL.test(blanked);

interface OpenCall {
  readonly name: string;
  argument: number;
}

const holdsBack = ({ name, argument }: OpenCall): boolean => HOLDS_EVERY_ARGUMENT.has(name) || ARGUMENT_READ_WHEN_NEEDED.get(name) === argument;

const NAME_START = /[A-Za-z_]/;
const NAME_CHARACTER = /[\w.]/;
const SPACE = /\s/;

/** The name a `(` after the name characters `run` calls: from their first letter or underscore, as CALL_NAME_BEFORE reads it. */
function nameOfRun(run: string): string {
  const first = run.search(NAME_START);
  return first === -1 ? "" : run.slice(first).toUpperCase();
}

/** The name characters before the next one, `char` read: a space keeps them for a `(` after it, anything else ends them. */
interface NameScan {
  run: string;
  afterSpace: boolean;
}

function scanned(scan: NameScan, char: string): void {
  if (NAME_CHARACTER.test(char)) [scan.run, scan.afterSpace] = [scan.afterSpace ? char : scan.run + char, false];
  else if (SPACE.test(char)) scan.afterSpace = true;
  else [scan.run, scan.afterSpace] = ["", false];
}

/** `open` after the bracket or comma `char`, the name before it read from `scan`. */
function bracketed(open: OpenCall[], char: string, scan: NameScan): void {
  const innermost = open.at(-1);
  if (char === "(") open.push({ name: nameOfRun(scan.run), argument: 0 });
  else if (char === ")") open.pop();
  else if (char === "," && innermost !== undefined) innermost.argument += 1;
}

/** For each position of literal-blanked text, whether an argument read only when needed holds it: any argument of IF,
 *  IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, LAMBDA or a deferred LAMBDA call, FILTER's if_empty or XLOOKUP's
 *  if_not_found. One pass, so a formula of many calls is read once. */
export function heldBackPositions(blanked: string): readonly boolean[] {
  const open: OpenCall[] = [];
  const scan: NameScan = { run: "", afterSpace: false };
  return codeUnits(blanked).map((char) => {
    const held = open.some(holdsBack);
    bracketed(open, char, scan);
    scanned(scan, char);
    return held;
  });
}
