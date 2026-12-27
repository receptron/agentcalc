/**
 * A union's member written as a TAKE, DROP or INDEX of a written reference at literal positions (`(TAKE(A1:A2,1),A3)`)
 * reads as the reference it answers, as `(A1,A3)` does (#574): each such union is written with its members' references
 * before the union is told apart from other brackets. Any other union, or one with a member it cannot write so, stays
 * as written. Pure: the evaluator supplies the reference a member answers and the formula's own cell.
 */
import { blankedLiterals } from "./percentOperator";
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
// A member name neither opening a call nor naming a sheet is one a LET or LAMBDA binds, so a call to it may be the
// bound function; it is matched on upper-cased text, as names are bound (`ıNDEX` is INDEX).
const MEMBER_NAME_BOUND = /(?<![\p{L}\p{N}_.$])(?:TAKE|DROP|INDEX)(?![\p{L}\p{N}_.$!]|\s*\()/u;

/** Whether `text` is a TAKE, DROP or INDEX of one written reference, not holding the own cell, at literal positions. */
export function isLiteralMemberCall(text: string, reachesOwnCell: (reference: string) => boolean): boolean {
  const call = wholeCall(text);
  if (call === null || !MEMBER_CALLS.has(call.name) || call.args.length < 2) return false;
  const [source = "", ...positions] = call.args.map((arg) => arg.trim());
  if (!isWrittenReference(source) || reachesOwnCell(source)) return false;
  return positions.every((position) => LITERAL_POSITION.test(position));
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

/** A union written in place: where its group opened and closed in the formula as received, and how much longer
 *  the text grew there. */
interface Rewrite {
  readonly open: number;
  readonly growth: number;
}

/** Where the group opening at `open` and closing at `close` (as received) closes now, after `rewrites` inside it. */
const closeNow = (open: number, close: number, rewrites: readonly Rewrite[]): number =>
  rewrites.reduce((at, rewrite) => (rewrite.open > open && rewrite.open < close ? at + rewrite.growth : at), close);

/** `formula` with each union holding a literal member call written with its members' references, innermost first; a
 *  formula binding a member's name is left as written. The brackets are found once: a union written in place moves
 *  only the closes of the groups holding it. */
export function withUnionMembersWritten(formula: string, reading: MemberReading): string {
  const blanked = blankedLiterals(formula);
  if (!MEMBER_CALL.test(blanked) || MEMBER_NAME_BOUND.test(blanked.toUpperCase())) return formula;
  const closes = closingBrackets(blanked);
  const rewrites: Rewrite[] = [];
  const scan = { text: formula };
  groupingOpens(blanked)
    .toReversed()
    .forEach((open) => {
      const close = closes[open] ?? -1;
      if (close < 0 || !MEMBER_CALL.test(blanked.slice(open, close))) return;
      const now = closeNow(open, close, rewrites);
      const union = writtenUnion(scan.text, open, now, reading);
      if (union === null) return;
      scan.text = scan.text.slice(0, open) + union + scan.text.slice(now + 1);
      rewrites.push({ open, growth: union.length - (now + 1 - open) });
    });
  return scan.text;
}
