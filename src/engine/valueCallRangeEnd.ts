/**
 * Whether a range argument has an operand that is a call answering a value, never a reference (`A1:RAND()`,
 * `SUM(B2):A1`), and no operand a call that may answer one: the range is an error whatever the call answers, so the
 * argument may be evaluated ahead of the call reading it, even where it draws. Pure.
 */

import { answersAnew, calledNames } from "./answersAlike";
import { formulaTokens, isWhitespace, type FormulaToken } from "./formulaTokens";
import { blankedLiterals } from "./percentOperator";
import { namesHandedAlone } from "./pieceByPieceCalls";
import { rangeChains, type RangeChain, type RangeOperand } from "./rangeOperands";
import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

// Built-in calls that may answer a reference beside `:`; every other built-in answers a value there.
const MAY_ANSWER_REFERENCE: ReadonlySet<string> = new Set([
  "IF",
  "IFS",
  "IFERROR",
  "IFNA",
  "CHOOSE",
  "SWITCH",
  "LET",
  "LAMBDA",
  "INDEX",
  "OFFSET",
  "INDIRECT",
  "TRIMRANGE",
  "ANCHORARRAY",
  "XLOOKUP",
  "TAKE",
  "DROP",
]);

// Draw from the cell's stream unless seeded, though the shared read-ahead list does not count them yet.
const DRAWS_FROM_STREAM: ReadonlySet<string> = new Set(["SAMPLE", "LHS", "RANDOM.DRAW"]);

interface WholeChain {
  readonly tokens: readonly FormulaToken[];
  readonly chain: RangeChain;
}

/** The one range chain the whole of `text` is, with its tokens; null when it is no such chain. */
function wholeChainOf(text: string): WholeChain | null {
  const tokens = formulaTokens(blankedLiterals(text), SPREADSHEET_ERRORS);
  const solid = tokens.flatMap((token, index) => (isWhitespace(token) ? [] : [index]));
  const chain = rangeChains(tokens).find(({ operands }) => operands[0]?.first === solid[0] && operands.at(-1)?.last === solid.at(-1));
  return chain === undefined ? null : { tokens, chain };
}

/** Whether the whole of `text` is one range chain with an operand that is a call of a built-in (`isBuiltIn`) answering
 *  a value, and none a call that may answer a reference: a workbook's own function may answer one. */
export function endsAtValueCall(text: string, isBuiltIn: (name: string) => boolean): boolean {
  const whole = wholeChainOf(text);
  const operands = whole?.chain.operands ?? [];
  const calls = operands.filter(({ kind }) => kind === "call");
  // A name or union beside it is read as a whole, its sheets and areas unknown here, so the chain is left to the call.
  if (operands.some(({ kind }) => kind === "name")) return false;
  return whole !== null && calls.length > 0 && calls.every((operand) => answersValue(whole.tokens, operand, isBuiltIn));
}

function answersValue(tokens: readonly FormulaToken[], { first }: RangeOperand, isBuiltIn: (name: string) => boolean): boolean {
  const name = tokens[first]?.text.toUpperCase() ?? "";
  return isBuiltIn(name) && !MAY_ANSWER_REFERENCE.has(name);
}

/** Whether `text` may draw where the shared read-ahead list does not see it: it calls SAMPLE, LHS or RANDOM.DRAW, or
 *  hands a helper by name a function that answers anew, draws so, or is the workbook's own (`isWorkbookFunction`). */
export function drawsUnseenAhead(text: string, isWorkbookFunction: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  const handed = namesHandedAlone(blanked).map((name) => name.toUpperCase());
  const unseen = (name: string): boolean => DRAWS_FROM_STREAM.has(name) || answersAnew(name) || isWorkbookFunction(name);
  return calledNames(blanked).some((name) => DRAWS_FROM_STREAM.has(name.toUpperCase())) || handed.some(unseen);
}

const UNQUOTED_SHEET_END = /[\p{L}\p{N}_.]*$/u;

/** The sheet written before the `!` at `bang` of `text`, unquoted. */
function sheetBefore(text: string, bang: number): { readonly sheet: string; readonly start: number } {
  if (text[bang - 1] === "'") {
    const opening = openingQuote(text, bang - 2);
    const start = opening === -1 ? 0 : opening;
    return { sheet: text.slice(start + 1, bang - 1).replaceAll("''", "'"), start };
  }
  const start = bang - (UNQUOTED_SHEET_END.exec(text.slice(0, bang))?.[0].length ?? 0);
  return { sheet: text.slice(start, bang), start };
}

/** Whether every sheet `text` names, anywhere outside its literals, is one `isSheet` knows, and none is written as a
 *  span of sheets or beside `:` (`S:Absent!A1`), which a missing sheet's #REF! could hide in. */
export function namesOnlyKnownSheets(text: string, isSheet: (name: string) => boolean): boolean {
  const blanked = blankedLiterals(text);
  const bangs = blanked.split("").flatMap((character, at) => (character === "!" ? [at] : []));
  return bangs.every((bang) => {
    if (endsErrorLiteral(text, bang)) return true;
    const { sheet, start } = sheetBefore(text, bang);
    return sheet !== "" && !sheet.includes(":") && text[start - 1] !== ":" && isSheet(sheet);
  });
}

/** Whether the `!` at `bang` of `text` ends an error literal (`#CALC!`, `#DIV/0!`) rather than a sheet's name. */
const endsErrorLiteral = (text: string, bang: number): boolean =>
  SPREADSHEET_ERRORS.some((error) => error.endsWith("!") && text.slice(bang + 1 - error.length, bang + 1).toUpperCase() === error);

/** Where the quote opening a quoted sheet name whose last character is at or before `from` stands: a doubled quote
 *  inside the name (`'O''S'`) is skipped. -1 when none opens it. */
function openingQuote(text: string, from: number): number {
  const at = text.lastIndexOf("'", from);
  return at > 0 && text[at - 1] === "'" ? openingQuote(text, at - 2) : at;
}
