/**
 * The calls that evaluate only some of their arguments (IF, IFS, IFERROR, IFNA, CHOOSE, SWITCH) or bind names their
 * arguments use (LET, LAMBDA). A call inside one is read when its piece is evaluated, never ahead: ahead, it would read
 * what a branch not taken reads. Pure: reads literal-blanked formula text.
 */

import { codeUnits } from "./codeUnits";
import { isNameSpelling } from "./nameCharacters";
import { DEFERRED_CALL } from "./boundNames";

const PIECE_BY_PIECE_NAMES = ["LET", "LAMBDA", "IF", "IFS", "IFERROR", "IFNA", "CHOOSE", "SWITCH"] as const;
const READ_PIECE_BY_PIECE: ReadonlySet<string> = new Set(PIECE_BY_PIECE_NAMES);
const NAMES_PIECE_BY_PIECE_CALL = new RegExp(`\\b(?:${PIECE_BY_PIECE_NAMES.join("|")})\\s*\\(`, "i");
const CALL_NAME_BEFORE = /([A-Za-z_][\w.]*)\s*$/;

// Calls whose every argument is read only when needed (ISOMITTED reads its argument's text, never its value), and the
// one argument others read only when needed: FILTER's if_empty and XLOOKUP's if_not_found, both counted from 0.
const HOLDS_EVERY_ARGUMENT: ReadonlySet<string> = new Set([...PIECE_BY_PIECE_NAMES, DEFERRED_CALL, "ISOMITTED"]);
const ARGUMENT_READ_WHEN_NEEDED: ReadonlyMap<string, number> = new Map([
  ["FILTER", 2],
  ["XLOOKUP", 3],
]);

/** Whether a call `name` reads its argument `at`, counted from 0, only when needed (holdsBack's rule for one call). */
export const readsOnlyWhenNeeded = (name: string, at: number): boolean => {
  const upper = name.toUpperCase();
  return HOLDS_EVERY_ARGUMENT.has(upper) || ARGUMENT_READ_WHEN_NEEDED.get(upper) === at;
};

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

/** A bracket open at a position: a call (its name, which argument), an array constant (`{`, no name), or a group. */
interface OpenBracket {
  readonly name: string;
  argument: number;
  /** Whether a bracket around this one holds its whole content back. */
  readonly inherited: boolean;
}

const holdsBack = ({ name, argument, inherited }: OpenBracket): boolean =>
  inherited || HOLDS_EVERY_ARGUMENT.has(name) || ARGUMENT_READ_WHEN_NEEDED.get(name) === argument;

const NAME_START = /[A-Za-z_]/;
const NAME_CHARACTER = /[\w.]/;
const SPACE = /\s/;
const ARRAY_CONSTANT = "{";
const OPENS = new Set(["(", "{"]);
const CLOSES = new Set([")", "}"]);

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

/** The name of the bracket `char` opens: `{` for an array constant, else the call named before it, "" for a group. */
const openedName = (char: string, scan: NameScan): string => (char === ARRAY_CONSTANT ? ARRAY_CONSTANT : nameOfRun(scan.run));

/** `open` after the bracket or comma `char`, the name before it read from `scan`; an array constant's commas are its own. */
function bracketed(open: OpenBracket[], char: string, scan: NameScan): void {
  const innermost = open.at(-1);
  const inherited = innermost !== undefined && holdsBack(innermost);
  if (OPENS.has(char)) open.push({ name: openedName(char, scan), argument: 0, inherited });
  else if (CLOSES.has(char)) open.pop();
  else if (char === "," && innermost !== undefined) innermost.argument += 1;
}

/** For each position of literal-blanked text, whether an argument read only when needed holds it: any argument of IF,
 *  IFS, IFERROR, IFNA, CHOOSE, SWITCH, LET, LAMBDA, ISOMITTED or a deferred LAMBDA call, FILTER's if_empty or XLOOKUP's
 *  if_not_found. One pass, each position decided by the innermost bracket alone. */
export function heldBackPositions(blanked: string): readonly boolean[] {
  const open: OpenBracket[] = [];
  const scan: NameScan = { run: "", afterSpace: false };
  return codeUnits(blanked).map((char) => {
    const innermost = open.at(-1);
    const held = innermost !== undefined && holdsBack(innermost);
    bracketed(open, char, scan);
    scanned(scan, char);
    return held;
  });
}

/** A call open at a position, as holdersInFormulaAt reads it: its name, where its `(` is, which argument. */
interface HolderFrame {
  readonly name: string;
  readonly open: number;
  argument: number;
  readonly outermostCall: HolderFrame | undefined;
}

/** A call holding a position in an argument it reads only when needed: its name, where its `(` is, which argument. */
export interface LazyArgumentHolder {
  readonly name: string;
  readonly open: number;
  readonly argument: number;
}

// The one call reading every argument only when needed whose reading no value decides: ISOMITTED reads none.
const READS_NO_ARGUMENT = "ISOMITTED";

/** Whether the frame is FILTER's if_empty, XLOOKUP's if_not_found or ISOMITTED's argument: an argument whose reading
 *  the call's other arguments decide. A choosing call's are left out: which it reads is its own decision. */
const readsOneArgumentWhenNeeded = ({ name, argument }: HolderFrame): boolean => name === READS_NO_ARGUMENT || ARGUMENT_READ_WHEN_NEEDED.get(name) === argument;

/** A frame opened at `open` inside `enclosing`, carrying the outermost named call it stands in. */
function frameOpened(name: string, open: number, enclosing: HolderFrame | undefined): HolderFrame {
  const frame: { name: string; open: number; argument: number; outermostCall: HolderFrame | undefined } = {
    name,
    open,
    argument: 0,
    outermostCall: enclosing?.outermostCall,
  };
  if (frame.outermostCall === undefined && name !== "") frame.outermostCall = frame;
  return frame;
}

const holderOf = ({ name, open, argument }: HolderFrame): LazyArgumentHolder => ({ name, open, argument });

/** For each position `at` of literal-blanked text, the call holding it in FILTER's if_empty, XLOOKUP's if_not_found or
 *  ISOMITTED's argument that stands in the formula itself, held by groups alone; one each, in the order of `at`, in one
 *  pass over the text. */
export function holdersInFormulaAt(blanked: string, at: readonly number[]): LazyArgumentHolder[] {
  const asked = new Set(at);
  const open: HolderFrame[] = [];
  const scan: NameScan = { run: "", afterSpace: false };
  const found = new Map<number, LazyArgumentHolder>();
  codeUnits(blanked).forEach((char, index) => {
    const innermost = open.at(-1);
    const outermostCall = asked.has(index) ? innermost?.outermostCall : undefined;
    if (outermostCall !== undefined && readsOneArgumentWhenNeeded(outermostCall)) found.set(outermostCall.open, holderOf(outermostCall));
    if (OPENS.has(char)) open.push(frameOpened(openedName(char, scan), index, innermost));
    else if (CLOSES.has(char)) open.pop();
    else if (char === "," && innermost !== undefined) innermost.argument += 1;
    scanned(scan, char);
  });
  return [...found.values()];
}

/** A bracket open at a position, as computesAnOffsetBase reads it: its call's name, which argument, and whether it
 *  sits inside an OFFSET's reference. */
interface BaseFrame {
  readonly name: string;
  argument: number;
  readonly inBase: boolean;
}

const inOffsetBase = (frame: BaseFrame | undefined): boolean => frame !== undefined && (frame.inBase || (frame.name === "OFFSET" && frame.argument === 0));

/** Whether a call computes some OFFSET's reference in literal-blanked text (`OFFSET(INDEX(…),…)`, `OFFSET((IF(…)),…)`):
 *  one pass, a bracket opened with a name inside an OFFSET's first argument. */
export function computesAnOffsetBase(blanked: string): boolean {
  const open: BaseFrame[] = [];
  const scan: NameScan = { run: "", afterSpace: false };
  return codeUnits(blanked).some((char) => {
    const innermost = open.at(-1);
    const name = OPENS.has(char) ? openedName(char, scan) : "";
    const computes = char === "(" && name !== "" && inOffsetBase(innermost);
    if (OPENS.has(char)) open.push({ name, argument: 0, inBase: inOffsetBase(innermost) });
    else if (CLOSES.has(char)) open.pop();
    else if (char === "," && innermost !== undefined) innermost.argument += 1;
    scanned(scan, char);
    return computes;
  });
}

/** Where an argument stands so far, as namesHandedAlone reads it: blank, one token, or more than one. */
interface ArgumentSoFar {
  start: number;
  end: number;
  tokens: number;
}

const ENDS_ARGUMENT = new Set([",", ")", "}"]);
const BREAKS_TOKEN = /[\s,(){};]/;

/** The text written alone as a whole argument of a call in literal-blanked text, when it spells a name
 *  (`MAP(A1:A2,RAND)` hands `RAND`): one pass, each argument's single token kept by its bounds. */
export function namesHandedAlone(blanked: string): string[] {
  const open: ArgumentSoFar[] = [];
  const handed: string[] = [];
  codeUnits(blanked).forEach((char, at) => {
    const current = open.at(-1);
    if (current !== undefined && ENDS_ARGUMENT.has(char) && current.tokens === 1) handed.push(blanked.slice(current.start, current.end));
    if (current !== undefined && !BREAKS_TOKEN.test(char)) extendToken(current, at);
    if (OPENS.has(char)) open.push({ start: at + 1, end: at + 1, tokens: 0 });
    if (current !== undefined && OPENS.has(char)) current.tokens = 2;
    if (CLOSES.has(char)) open.pop();
    if (char === "," && current !== undefined) Object.assign(current, { start: at + 1, end: at + 1, tokens: 0 });
  });
  return handed.filter(isNameSpelling);
}

/** `argument` with the token character at `at` taken in: a new token unless the one before it ended just here. */
function extendToken(argument: ArgumentSoFar, at: number): void {
  if (argument.tokens === 0 || argument.end !== at) Object.assign(argument, { start: at, tokens: argument.tokens + 1 });
  argument.end = at + 1;
}
