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
  if (!SLICE_CALLS.has(name) || !isLiteralMemberCall(call, reading.reachesOwnCell)) return null;
  const reference = reading.referenceOf(call.trim());
  return reference !== null && isWrittenReference(reference) ? { start, end, reference } : null;
}

/** `formula` with each range operand that is a literal TAKE or DROP call written as the reference it answers; a
 *  formula binding either name is left as written. */
export function withSliceRangeEndsWritten(formula: string, reading: MemberReading): string {
  const blanked = blankedLiterals(formula);
  if (!SLICE_CALL.test(blanked) || !blanked.includes(":") || MEMBER_NAME_BOUND.test(blanked.toUpperCase())) return formula;
  const tokens = formulaTokens(blanked, SPREADSHEET_ERRORS);
  const starts = tokenStarts(tokens.map((token) => token.text));
  const operandRewrite = ({ first, last }: RangeOperand): Rewrite[] => {
    const rewrite = sliceRewrite(formula, starts[first] ?? 0, starts[last + 1] ?? 0, reading);
    return rewrite === null ? [] : [rewrite];
  };
  const rewrites = rangeChains(tokens).flatMap((chain) => chain.operands.flatMap(operandRewrite));
  return rewrites.reduceRight((text, { start, end, reference }) => text.slice(0, start) + reference + text.slice(end), formula);
}
