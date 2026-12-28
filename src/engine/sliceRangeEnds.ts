/**
 * A range operand written as a TAKE or DROP of a written reference at literal positions (`TAKE(A1:A2,1):A3`) reads as
 * the reference it answers, as `A1:A3` does (#574), as an INDEX there already does: each such operand is written as its
 * reference before the formula is read. Any other operand stays as written. Pure: the evaluator supplies the reference a
 * call answers and the formula's own cell.
 */
import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import { wholeCall } from "./heldDecisions";
import { blankedLiterals } from "./percentOperator";
import { isInvocation } from "./rangeOperandBrackets";
import { rangeChains, type RangeChain, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";
import { isLiteralMemberCall, MEMBER_NAME_BOUND, type MemberReading } from "./unionSliceMembers";

const SLICE_CALLS = new Set(["TAKE", "DROP"]);
// What may stand just before a chain whose slices are written: nothing, an operator, a separator, a bracket or a space.
const CHAIN_OPENER = /^(?:|[=(,;{+\-*/^&]|<>?|>=?|<=|\s+)$/u;
// A cell or a range of cells written bare, on the formula's own sheet.
const CELLS = /^\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?$/i;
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
  return reference !== null && CELLS.test(reference) ? { start, end, reference } : null;
}

/** Whether `chain`'s slices may be written as references and read as the range the chain then writes, needing nothing
 *  more than bounding: it opens the formula or follows an operator, a separator or a bracket (not a sheet's `!`), and
 *  each operand is on the formula's own sheet, written bare, a written end being a cell. */
const writesSlicesIn = (chain: RangeChain, tokens: readonly FormulaToken[]): boolean =>
  CHAIN_OPENER.test(tokens[(chain.operands[0]?.first ?? 0) - 1]?.text ?? "") &&
  chain.operands.every(({ namesSheet, spansSheets, kind, end }) => !namesSheet && !spansSheets && (kind !== "reference" || end === "cell"));

/** Whether a space in `tokens` stands between two operands, where the grammar decides whether it intersects them
 *  (`(TAKE(A1,1):A3) A1:A2`) or brackets a call (`SUM (TAKE(…)):A3`); read once, left to right. */
function spacesOperands(tokens: readonly FormulaToken[]): boolean {
  const spacedAt = (at: number): boolean => tokens[at - 1] !== undefined && isWhitespace(tokens[at - 1] ?? { text: "" });
  const solid = tokens.flatMap((token, at) => (isWhitespace(token) ? [] : [{ text: token.text, spaced: spacedAt(at) }]));
  return solid.some(({ text, spaced }, at) => spaced && OPERAND_START.test(text) && OPERAND_END.test(solid[at - 1]?.text ?? ""));
}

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
    const rewrite = isInvocation(tokens, first) ? null : sliceRewrite(formula, starts[first] ?? 0, starts[last + 1] ?? 0, reading);
    return rewrite === null ? [] : [rewrite];
  };
  if (spacesOperands(tokens)) return formula;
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
