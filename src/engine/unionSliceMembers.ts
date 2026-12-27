/**
 * A union's member written as a TAKE, DROP or INDEX of a written reference at literal positions (`(TAKE(A1:A2,1),A3)`)
 * reads as the reference it answers, as `(A1,A3)` does (#574): each such union is written with its members' references
 * before the union is told apart from other brackets. Any other union, or one with a member it cannot write so, stays
 * as written. Pure: the evaluator supplies the reference a member answers and the formula's own cell.
 */
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { wholeCall } from "./heldDecisions";
import { stripOuterParens } from "./outerParens";
import { isSoleReference } from "./spillCandidate";
import { isUnion } from "./referenceAreas";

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
const CALLS_BRACKET = /[\w.$)\]]$/;

/** Whether `text` is a TAKE, DROP or INDEX of one written reference, not holding the own cell, at literal positions. */
export function isLiteralMemberCall(text: string, reachesOwnCell: (reference: string) => boolean): boolean {
  const call = wholeCall(text);
  if (call === null || !MEMBER_CALLS.has(call.name) || call.args.length < 2) return false;
  const [source = "", ...positions] = call.args.map((arg) => arg.trim());
  if (!isSoleReference(source) || isUnion(source) || reachesOwnCell(source)) return false;
  return positions.every((position) => LITERAL_POSITION.test(position));
}

/** A member as the written union holds it: a written reference or union as itself, a literal member call as its
 *  reference. */
function writtenMember(piece: string, reading: MemberReading): string | null {
  const member = stripOuterParens(piece.trim()).trim();
  if (isSoleReference(member)) return member;
  if (isUnion(piece)) return piece.trim();
  if (!isLiteralMemberCall(member, reading.reachesOwnCell)) return null;
  const reference = reading.referenceOf(member);
  return reference !== null && isSoleReference(reference) ? reference : null;
}

/** The union grouped at `open` written with its members' references, or null to leave it as written. */
function writtenUnion(formula: string, open: number, close: number, reading: MemberReading): string | null {
  const pieces = parseFunctionArgs(formula.slice(open + 1, close));
  const isMemberCall = (piece: string): boolean => isLiteralMemberCall(piece, reading.reachesOwnCell);
  if (pieces.length < 2 || !pieces.some(isMemberCall)) return null;
  const members = pieces.map((piece) => writtenMember(piece, reading));
  return members.every((member): member is string => member !== null) ? `(${members.join(",")})` : null;
}

/** `formula` with each union holding a literal member call written with its members' references, innermost first. */
export function withUnionMembersWritten(formula: string, reading: MemberReading): string {
  const blanked = blankedLiterals(formula);
  const opens = [...blanked.matchAll(/\(/g)].map((match) => match.index).filter((at) => !CALLS_BRACKET.test(blanked.slice(0, at).trimEnd()));
  return opens.reduceRight((text, open) => {
    const close = closingBracket(blankedLiterals(text), open);
    const union = close < 0 ? null : writtenUnion(text, open, close, reading);
    return union === null ? text : text.slice(0, open) + union + text.slice(close + 1);
  }, formula);
}
