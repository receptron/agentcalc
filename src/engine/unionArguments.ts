/**
 * A union (`(A1:A2,C1)`, references joined by commas inside brackets) given to a function that reads
 * every argument as a list of values is that function given each area: `SUM((A1:A2,C1))` reads as
 * `SUM(A1:A2,C1)`, as Excel adds a union's areas. Pure.
 */

import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { isUnion, unionPieces } from "./referenceAreas";

// Functions whose every argument is a list of values, so a union's areas read as separate arguments.
const UNION_READERS = new Set([
  "SUM",
  "SUMSQ",
  "PRODUCT",
  "COUNT",
  "COUNTA",
  "AVERAGE",
  "AVERAGEA",
  "MAX",
  "MAXA",
  "MIN",
  "MINA",
  "MEDIAN",
  "MODE",
  "MODE.SNGL",
  "STDEV",
  "STDEV.S",
  "STDEV.P",
  "STDEVA",
  "STDEVP",
  "STDEVPA",
  "VAR",
  "VAR.S",
  "VAR.P",
  "VARA",
  "VARP",
  "VARPA",
  "AVEDEV",
  "DEVSQ",
  "GEOMEAN",
  "HARMEAN",
  "KURT",
  "SKEW",
  "SKEW.P",
  "MODE.MULT",
  "GCD",
  "LCM",
  "MULTINOMIAL",
  "AND",
  "OR",
  "XOR",
]);

/** Whether a function given a union reads its areas as separate arguments. */
export const readsUnionAreas = (name: string): boolean => UNION_READERS.has(name.toUpperCase());

// A LET or LAMBDA may bind a reader's name (`LET(MAX, LAMBDA(…), MAX((A1,B1)))`): inside one, a union
// is rewritten when its piece is evaluated, after the names are written in.
const BINDS_NAMES = /^(?:LET|LAMBDA)$/i;

// A union is written as a bracket opening an argument: right after a call's bracket or a comma.
const MAY_HOLD_UNION = /[(,]\s*\(/;
const NAME_BEFORE = /(?<![\w.$])([A-Za-z][A-Za-z0-9.]*)\s*$/;
const ARGUMENT_START = /[(,]\s*$/;
const ARGUMENT_END = /\s*[,)]/y;

/** Whether an argument ends at `from`: only spaces before the next `,` or `)`. */
function endsArgumentAt(blanked: string, from: number): boolean {
  ARGUMENT_END.lastIndex = from;
  return ARGUMENT_END.test(blanked);
}
// The longest function name, with room for spaces before its bracket.
const NAME_WINDOW = 64;

/** A bracket open at this point: the call it belongs to (empty for a plain bracket), and whether a
 *  LET or LAMBDA encloses it. */
interface Opening {
  name: string;
  insideBinding: boolean;
}

function openingAt(blanked: string, index: number, outer: Opening | undefined): Opening {
  const name = NAME_BEFORE.exec(blanked.slice(Math.max(0, index - NAME_WINDOW), index))?.[1] ?? "";
  return { name, insideBinding: (outer?.insideBinding ?? false) || BINDS_NAMES.test(name) };
}

/** The union a call answers (`IF(…,(A1,B1),…)`), written out, or null. Without one, no call is read. */
export type UnionAnswer = (call: string) => string | null;

const CALL_START = /[A-Za-z][A-Za-z0-9.]*\s*\(/y;

/** Where the argument starting at `index` closes: its bracket, or a call's; -1 when it is neither. */
function argumentClose(blanked: string, index: number): number {
  if (blanked[index] === "(") return closingBracket(blanked, index);
  CALL_START.lastIndex = index;
  return CALL_START.test(blanked) ? closingBracket(blanked, CALL_START.lastIndex - 1) : -1;
}

/** The union written, or answered by a call, as a whole argument of a reader at `index`, written as
 *  its areas, and where it closes; or null. */
function unionAt(
  formula: string,
  blanked: string,
  index: number,
  enclosing: Opening | undefined,
  answer: UnionAnswer,
): { areas: string; close: number } | null {
  if (!enclosing || enclosing.insideBinding || !readsUnionAreas(enclosing.name)) return null;
  if (!ARGUMENT_START.test(blanked.slice(Math.max(0, index - NAME_WINDOW), index))) return null;
  const close = argumentClose(blanked, index);
  if (close === -1 || !endsArgumentAt(blanked, close + 1)) return null;
  const written = formula.slice(index, close + 1);
  // A call is asked only when a union may be written inside it, so most calls cost nothing more.
  const union = isUnion(written) ? written : MAY_HOLD_UNION.test(written) ? answer(written) : null;
  const areas = union === null ? null : unionPieces(union);
  return areas !== null && areas.length > 1 ? { areas: areas.join(","), close } : null;
}

const noCalls: UnionAnswer = () => null;

/** `formula` with each union given to a union-reading function written as its areas, in one pass; a
 *  call answering a union is read through `answer`. */
export function spreadUnionArguments(formula: string, answer: UnionAnswer = noCalls): string {
  if (!MAY_HOLD_UNION.test(formula)) return formula;
  const blanked = blankedLiterals(formula);
  const pieces: string[] = [];
  const opened: Opening[] = [];
  const cursor = { at: 0, index: 0 };
  while (cursor.index < blanked.length) {
    const char = blanked[cursor.index] ?? "";
    const union = char === "(" || /[A-Za-z]/.test(char) ? unionAt(formula, blanked, cursor.index, opened.at(-1), answer) : null;
    if (union) {
      pieces.push(formula.slice(cursor.at, cursor.index), union.areas);
      cursor.at = cursor.index = union.close + 1;
      continue;
    }
    if (char === "(") opened.push(openingAt(blanked, cursor.index, opened.at(-1)));
    if (char === ")") opened.pop();
    cursor.index += 1;
  }
  pieces.push(formula.slice(cursor.at));
  return pieces.join("");
}
