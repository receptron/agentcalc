/**
 * A range operand written as a TAKE or DROP of a written reference at literal positions (`TAKE(A1:A2,1):A3`) reads as
 * the reference it answers, as `A1:A3` does (#574), as an INDEX there already does: each such operand is written as its
 * reference before the formula is read. Any other operand stays as written. Pure: the evaluator supplies the reference a
 * call answers and the formula's own cell.
 */
import { formulaTokens, isWhitespace, lastSolidIndex, nextSolidToken, type FormulaToken } from "./formulaTokens";
import { wholeCall, isWrittenReference } from "./heldDecisions";
import { blankedLiterals } from "./percentOperator";
import { rangeChains, type RangeChain, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { isLiteralMemberCall, MEMBER_NAME_BOUND, type MemberReading } from "./unionSliceMembers";

const SLICE_CALLS = new Set(["TAKE", "DROP"]);
const SHEET_MARK = "!";
// What may end or start an operand across a space, which the space then intersects with or brackets as a call.
const OPERAND_END = /[\p{L}\p{N}_.$)}"'#!]$/u;
const OPERAND_START = /^[\p{L}\p{N}_.$({"'#]/u;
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

/** The operand at `start`..`end` of `formula` as its slice's reference, when it is a literal TAKE or DROP call
 *  answering a reference on the formula's own sheet, written bare. */
function sliceRewrite(formula: string, start: number, end: number, reading: MemberReading): Rewrite | null {
  const call = formula.slice(start, end);
  const name = wholeCall(call)?.name ?? "";
  if (!SLICE_CALLS.has(name) || !isLiteralMemberCall(call, reading.reachesOwnCell)) return null;
  const reference = reading.referenceOf(call.trim());
  return reference !== null && isWrittenReference(reference) && !reference.includes(SHEET_MARK) ? { start, end, reference } : null;
}

/** Whether `chain`'s slices may be written as references and read as the range the chain then writes, needing nothing
 *  more than bounding: each operand is on the formula's own sheet, written bare, and no space stands beside the chain,
 *  where the grammar decides whether it intersects (`A1:A2 TAKE(A1,1):A3`) or brackets a call (`SUM (TAKE(…)):A3`). */
function writesSlicesIn(chain: RangeChain, tokens: readonly FormulaToken[]): boolean {
  const first = chain.operands[0]?.first ?? 0;
  const last = chain.operands.at(-1)?.last ?? 0;
  const spacedBefore = isSpace(tokens[first - 1]) && OPERAND_END.test(tokens[lastSolidIndex(tokens, first)]?.text ?? "");
  const spacedAfter = isSpace(tokens[last + 1]) && OPERAND_START.test(nextSolidToken(tokens, last)?.text ?? "");
  return !spacedBefore && !spacedAfter && chain.operands.every(({ namesSheet, spansSheets }) => !namesSheet && !spansSheets);
}

const isSpace = (token: FormulaToken | undefined): boolean => token !== undefined && isWhitespace(token);

/** `formula` with each operand of a chain `writesSlicesIn` permits that is a literal TAKE or DROP call written as the
 *  reference it answers; a formula binding either name is left as written. Only the operands of a chain standing in no
 *  other chain's operand are read (`rangeChains`): a slice ending a range inside the right-hand end of another range is
 *  left as written. */
export function withSliceRangeEndsWritten(formula: string, reading: MemberReading): string {
  const blanked = blankedLiterals(formula);
  if (!SLICE_CALL.test(blanked) || !blanked.includes(":") || MEMBER_NAME_BOUND.test(blanked.toUpperCase())) return formula;
  const tokens = formulaTokens(blanked, SPREADSHEET_ERRORS);
  const starts = tokenStarts(tokens.map((token) => token.text));
  const operandRewrite = ({ first, last }: RangeOperand): Rewrite[] => {
    const rewrite = sliceRewrite(formula, starts[first] ?? 0, starts[last + 1] ?? 0, reading);
    return rewrite === null ? [] : [rewrite];
  };
  const chains = rangeChains(tokens).filter((chain) => writesSlicesIn(chain, tokens));
  return splicedIn(
    formula,
    chains.flatMap((chain) => chain.operands.flatMap(operandRewrite)),
  );
}

/** `formula` with each rewrite, in order left to right, written in. */
function splicedIn(formula: string, rewrites: readonly Rewrite[]): string {
  const pieces: string[] = [];
  const read = rewrites.reduce((from, { start, end, reference }) => (pieces.push(formula.slice(from, start), reference), end), 0);
  pieces.push(formula.slice(read));
  return pieces.join("");
}
