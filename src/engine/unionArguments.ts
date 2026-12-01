/**
 * A union (`(A1:A2,C1)`, references joined by commas inside brackets) given to a function that reads
 * every argument as a list of values is that function given each area: `SUM((A1:A2,C1))` reads as
 * `SUM(A1:A2,C1)`, as Excel adds a union's areas. Pure.
 */

import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { unionPieces } from "./referenceAreas";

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

const CALL = /(?<![\w.$])([A-Za-z][A-Za-z0-9.]*)\s*\(/g;

/** Whether a function given a union reads its areas as separate arguments. */
export const readsUnionAreas = (name: string): boolean => UNION_READERS.has(name.toUpperCase());

/** An argument with a union in it written as its areas, joined as separate arguments. */
function spreadArgument(arg: string): string {
  const areas = unionPieces(arg);
  const isUnion = areas !== null && areas.length > 1;
  return isUnion ? areas.join(",") : spreadUnionArguments(arg);
}

/** A union-reading call's argument list rewritten, or null when no argument is a union. */
function spreadCallArguments(inner: string): string | null {
  const args = parseFunctionArgs(inner);
  const spread = args.map(spreadArgument);
  return spread.some((arg, index) => arg !== args[index]) ? spread.join(",") : null;
}

// A LET or LAMBDA may bind a reader's name (`LET(MAX, LAMBDA(…), MAX((A1,B1)))`): its pieces are
// rewritten when they are evaluated, after the names are written in.
const BINDS_NAMES = /^(?:LET|LAMBDA)$/i;

// A union is written as a bracket opening an argument: right after a call's bracket or a comma.
const MAY_HOLD_UNION = /[(,]\s*\(/;

/** `formula` with each union given to a union-reading function written as its areas. */
export function spreadUnionArguments(formula: string): string {
  if (!MAY_HOLD_UNION.test(formula)) return formula;
  const blanked = blankedLiterals(formula);
  const pieces: string[] = [];
  const cursor = { at: 0, skipUntil: 0 };
  Array.from(blanked.matchAll(CALL)).forEach((match) => {
    const open = match.index + match[0].length - 1;
    const close = closingBracket(blanked, open);
    if (match.index < Math.max(cursor.at, cursor.skipUntil) || close === -1) return;
    if (BINDS_NAMES.test(match[1] ?? "")) cursor.skipUntil = close;
    if (!readsUnionAreas(match[1] ?? "")) return;
    const spread = spreadCallArguments(formula.slice(open + 1, close));
    if (spread === null) return;
    pieces.push(formula.slice(cursor.at, open + 1), spread);
    cursor.at = close;
  });
  pieces.push(formula.slice(cursor.at));
  return pieces.join("");
}
