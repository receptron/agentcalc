/**
 * A range operand written as a TAKE or DROP of a written reference at literal positions (`TAKE(A1:A2,1):A3`) reads as
 * the reference it answers, as `A1:A3` does (#574), as an INDEX there already does: each such operand is written as its
 * reference before the formula is read. Any other operand stays as written. Pure: the evaluator supplies the reference a
 * call answers and the formula's own cell.
 */
import { formulaTokens } from "./formulaTokens";
import { wholeCall, isWrittenReference } from "./heldDecisions";
import { blankedLiterals } from "./percentOperator";
import { rangeChains, type RangeOperand } from "./rangeOperands";
import type { TextSpan } from "./rangeOperandBrackets";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { isLiteralMemberCall, MEMBER_NAME_BOUND, type MemberReading } from "./unionSliceMembers";

const SLICE_CALLS = new Set(["TAKE", "DROP"]);
const SLICE_CALL = /(?<![\p{L}\p{N}_.$])(?:TAKE|DROP)\s*\(/iu;

interface Rewrite {
  readonly start: number;
  readonly end: number;
  readonly reference: string;
}

/** Where each token of `texts` starts in the text they make, and where the last ends. */
const tokenStarts = (texts: readonly string[]): number[] => {
  const written = { length: 0 };
  return [0, ...texts.map((text) => (written.length += text.length))];
};

/** The operand at `start`..`end` of `formula` as its slice's reference, when it is a literal TAKE or DROP call. */
function sliceRewrite(formula: string, start: number, end: number, reading: MemberReading): Rewrite | null {
  const call = formula.slice(start, end);
  const name = wholeCall(call)?.name ?? "";
  if (!SLICE_CALLS.has(name) || standsAfterSpacedName(formula, start) || !isLiteralMemberCall(call, reading.reachesOwnCell)) return null;
  const reference = reading.referenceOf(call.trim());
  return reference !== null && isWrittenReference(reference) ? { start, end, reference } : null;
}

// After a name and a space (`SUM (TAKE(A1:A2,1)):A3`, read with its brackets gone) the grammar decides whether the
// space intersects or brackets a call, so the operand is left to it.
const SPACED_NAME_BEFORE = /[\p{L}\p{N}_.$)]\s+$/u;

/** Whether the operand at `start` follows a name or a bracket with only a space between. */
const standsAfterSpacedName = (formula: string, start: number): boolean => SPACED_NAME_BEFORE.test(formula.slice(0, start));

/** Where each written reference now stands in the rewritten text, for the caller to set on its sheet. */
export interface SlicesWritten {
  readonly text: string;
  readonly spliced: readonly TextSpan[];
}

/** `formula` with each range operand that is a literal TAKE or DROP call written as the reference it answers, and where
 *  each now stands; a formula binding either name is left as written. Only the operands of a chain standing in no other
 *  chain's operand are read (`rangeChains`), so a slice ending a range inside another range's end is left as written. */
export function sliceRangeEndsWritten(formula: string, reading: MemberReading): SlicesWritten {
  const unchanged = { text: formula, spliced: [] };
  const blanked = blankedLiterals(formula);
  if (!SLICE_CALL.test(blanked) || !blanked.includes(":") || MEMBER_NAME_BOUND.test(blanked.toUpperCase())) return unchanged;
  const tokens = formulaTokens(blanked, SPREADSHEET_ERRORS);
  const starts = tokenStarts(tokens.map((token) => token.text));
  const operandRewrite = ({ first, last }: RangeOperand): Rewrite[] => {
    const rewrite = sliceRewrite(formula, starts[first] ?? 0, starts[last + 1] ?? 0, reading);
    return rewrite === null ? [] : [rewrite];
  };
  const rewrites = rangeChains(tokens).flatMap((chain) => chain.operands.flatMap(operandRewrite));
  return rewrites.length === 0 ? unchanged : splicedIn(formula, rewrites);
}

/** `formula` with each rewrite (left to right) written in, and the spans the references take in the result. */
function splicedIn(formula: string, rewrites: readonly Rewrite[]): SlicesWritten {
  const pieces: string[] = [];
  const spliced: TextSpan[] = [];
  const read = rewrites.reduce((from, { start, end, reference }) => {
    pieces.push(formula.slice(from, start));
    const at = pieces.join("").length;
    spliced.push({ start: at, end: at + reference.length });
    pieces.push(reference);
    return end;
  }, 0);
  pieces.push(formula.slice(read));
  return { text: pieces.join(""), spliced };
}
