/**
 * A union's member written as a TAKE, DROP or INDEX of a written reference at literal positions (`(TAKE(A1:A2,1),A3)`)
 * reads as the reference it answers, as `(A1,A3)` does (#574): each such union is written with its members' references
 * before the union is told apart from other brackets. Any other union, or one with a member it cannot write so, stays
 * as written. Pure: the evaluator supplies the reference a member answers and the formula's own cell.
 */
import { blankedLiterals } from "./percentOperator";
import { deepestBracket } from "./aggregateDrawnValues";
import { MAX_BRACKET_DEPTH } from "./drawingFallback";
import { closingBrackets } from "./referenceCalls";
import { characterBeforeSpaces, NAME_CHARACTERS } from "./nameCharacters";
import { parseFunctionArgs } from "./expressionText";
import { isWrittenReference, wholeCall } from "./heldDecisions";
import { stripOuterParens } from "./outerParens";
import { isUnion, unionPieces } from "./referenceAreas";

/** What writing a union's members asks of the evaluator. */
export interface MemberReading {
  /** The reference a member call answers, or null for none. */
  readonly referenceOf: (call: string) => string | null;
  /** Whether a written reference holds the formula's own cell, which a member may not read. */
  readonly reachesOwnCell: (reference: string) => boolean;
}

const MEMBER_CALLS = new Set(["TAKE", "DROP", "INDEX"]);
const LITERAL_POSITION = /^[+-]?\d+$/;
// A bracket opened right after a name, a cell or a closing bracket is a call's, not a grouping.
const CALLS_BRACKET = new RegExp(`^[${NAME_CHARACTERS}$)\\]]$`, "u");
const MEMBER_CALL = /(?<![\p{L}\p{N}_.$])(?:TAKE|DROP|INDEX)\s*\(/iu;
const MEMBER_CALLS_ALL = new RegExp(MEMBER_CALL.source, "giu");
// An array constant's brackets on the walk: its commas are no union's.
const IN_ARRAY = -2;
// A member name neither opening a call nor naming a sheet is one a LET or LAMBDA binds, so a call to it may be the
// bound function; it is matched on upper-cased text, as names are bound (`ıNDEX` is INDEX).
export const MEMBER_NAME_BOUND = /(?<![\p{L}\p{N}_.$])(?:TAKE|DROP|INDEX)(?![\p{L}\p{N}_.$!]|\s*\()/u;

/** Whether `text` is a TAKE, DROP or INDEX of one written reference, not holding the own cell, at literal positions. */
export function isLiteralMemberCall(text: string, reachesOwnCell: (reference: string) => boolean): boolean {
  const member = literalMember(text);
  return member !== null && !reachesOwnCell(member.source);
}

/** For a TAKE, DROP or INDEX of one written reference at literal positions: its name, its count of arguments and that
 *  reference, without brackets; null for any other text. */
export function literalMember(text: string): { name: string; count: number; source: string } | null {
  const call = wholeCall(text);
  if (call === null || !MEMBER_CALLS.has(call.name) || call.args.length < 2) return null;
  const [written = "", ...positions] = call.args.map((arg) => arg.trim());
  // Bracketed (`(A1:A4)`) or not, the source is told apart from the own cell as the reference it writes.
  const source = stripOuterParens(written).trim();
  if (!isWrittenReference(source) || !positions.every((position) => LITERAL_POSITION.test(position))) return null;
  return { name: call.name, count: call.args.length, source };
}

/** A member as the written union holds it: a written reference or union as itself, a literal member call as its
 *  reference. */
function writtenMember(piece: string, reading: MemberReading): string | null {
  const member = stripOuterParens(piece.trim()).trim();
  if (isWrittenReference(member)) return member;
  if (isUnion(piece) && (unionPieces(piece) ?? []).every(isWrittenReference)) return piece.trim();
  if (!isLiteralMemberCall(member, reading.reachesOwnCell)) return null;
  const reference = reading.referenceOf(member);
  return reference !== null && isWrittenReference(reference) ? reference : null;
}

/** The union grouped at `open` written with its members' references, or null to leave it as written. */
function writtenUnion(formula: string, open: number, close: number, reading: MemberReading): string | null {
  const pieces = parseFunctionArgs(formula.slice(open + 1, close));
  const isMemberCall = (piece: string): boolean => isLiteralMemberCall(piece, reading.reachesOwnCell);
  if (pieces.length < 2 || !pieces.some(isMemberCall)) return null;
  const members = pieces.map((piece) => writtenMember(piece, reading));
  return members.every((member): member is string => member !== null) ? `(${members.join(",")})` : null;
}

/** The grouping brackets of `blanked` (literal-blanked), by where each opens. */
const groupingOpens = (blanked: string): number[] =>
  [...blanked.matchAll(/\(/g)].map((match) => match.index).filter((at) => !CALLS_BRACKET.test(characterBeforeSpaces(blanked, at)));

/** Each bracket of `blanked` with the bracket it sits in (-1 at the top, IN_ARRAY in an array constant), and the
 *  brackets holding a comma of their own. */
function bracketTree(blanked: string): { parentOf: Map<number, number>; commaOwners: Set<number> } {
  const parentOf = new Map<number, number>();
  const commaOwners = new Set<number>();
  const open: number[] = [];
  blanked.split("").forEach((character, at) => {
    if (character === "(") parentOf.set(at, open.at(-1) ?? -1);
    if (character === "(" || character === "{") open.push(character === "(" ? at : IN_ARRAY);
    if (character === ")" || character === "}") open.pop();
    const inside = open.at(-1) ?? -1;
    if (character === "," && inside >= 0) commaOwners.add(inside);
  });
  return { parentOf, commaOwners };
}

/** The groups of `blanked` a member call is a piece of, bracketed or not, right to left: each call walks out through
 *  the groups wrapping it alone to the first holding a comma, past none walked already, so the formula is walked once. */
function memberGroups(blanked: string): number[] {
  const { parentOf, commaOwners } = bracketTree(blanked);
  const grouping = new Set(groupingOpens(blanked));
  const [walked, found] = [new Set<number>(), new Set<number>()];
  [...blanked.matchAll(MEMBER_CALLS_ALL)].forEach((call) => {
    const at = { group: parentOf.get(call.index + call[0].length - 1) ?? -1 };
    while (grouping.has(at.group) && !walked.has(at.group) && !commaOwners.has(at.group)) {
      walked.add(at.group);
      at.group = parentOf.get(at.group) ?? -1;
    }
    if (grouping.has(at.group) && commaOwners.has(at.group)) found.add(at.group);
  });
  return [...found].sort((first, second) => second - first);
}

/** The unions written in place so far, right to left: where each group opened in the formula as received, and the
 *  text's growth from all of them up to each. */
interface Rewrites {
  readonly opens: number[];
  readonly grownBy: number[];
}

/** The first of `opens` (falling) before `close`, found by halving: every later one is too. */
const firstBefore = (opens: readonly number[], close: number): number => {
  const search = { low: 0, high: opens.length };
  while (search.low < search.high) {
    const middle = Math.floor((search.low + search.high) / 2);
    if ((opens[middle] ?? 0) < close) search.high = middle;
    else search.low = middle + 1;
  }
  return search.low;
};

/** Where the group closing at `close` (as received) closes now, after the rewrites inside it: those opened after its
 *  own open, which every rewrite so far is, and before its close. */
const closeNow = (close: number, { opens, grownBy }: Rewrites): number => {
  const inside = firstBefore(opens, close);
  return close + (grownBy.at(-1) ?? 0) - (grownBy[inside - 1] ?? 0);
};

/** `formula` with each union holding a literal member call written with its members' references, innermost first; a
 *  formula binding a member's name is left as written. The brackets are found once: a union written in place moves
 *  only the closes of the groups holding it. */
export function withUnionMembersWritten(formula: string, reading: MemberReading): string {
  const blanked = blankedLiterals(formula);
  if (!MEMBER_CALL.test(blanked) || MEMBER_NAME_BOUND.test(blanked.toUpperCase())) return formula;
  // Excel nests no deeper; a deeper formula keeps its reading, so the members' reading stays bounded.
  if (deepestBracket(blanked) > MAX_BRACKET_DEPTH) return formula;
  const closes = closingBrackets(blanked);
  const rewrites: Rewrites = { opens: [], grownBy: [] };
  const scan = { text: formula };
  memberGroups(blanked).forEach((open) => {
    const close = closes[open] ?? -1;
    if (close < 0) return;
    const now = closeNow(close, rewrites);
    const union = writtenUnion(scan.text, open, now, reading);
    if (union === null) return;
    scan.text = scan.text.slice(0, open) + union + scan.text.slice(now + 1);
    rewrites.opens.push(open);
    rewrites.grownBy.push((rewrites.grownBy.at(-1) ?? 0) + union.length - (now + 1 - open));
  });
  return scan.text;
}
