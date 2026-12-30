/**
 * Whether a call is lifted over nothing, so it answers alike whether a one-cell table's shape is kept or not. PERMITTED
 * only are these forms:
 * - `hasLiteralArgumentsOnly`: every argument a number or logical literal, or left out (`RANDARRAY(1,1)`, `SEQUENCE(1)`);
 * - `isLiftedOverNothing`: the whole text one call, written only with number and logical literals, the operators
 *   `+ - * / ^ & = < > %`, brackets, and calls, each bracket touching its name, to functions the caller permits; every call
 *   inside it answers no table, and a comma stands only between a call's arguments (`SORT(RAND()*2)`). No array can arise
 *   anywhere in it, so no part of it is lifted over one. Brackets nest no deeper than Excel's limit.
 * A reference, array, name, union, intersection or space can be lifted over where the shape is kept and read whole where
 * it is not (`SEQUENCE({2})`). Text is refused too, on purpose: it costs only a second calculation, never an answer.
 * Pure: which functions are permitted, and which calls may answer a table, is injected.
 */
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBracket } from "./referenceCalls";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { deepestBracket } from "./aggregateDrawnValues";
import { MAX_BRACKET_DEPTH } from "./drawingFallback";

const CALLED = /^([A-Z_][\w.]*)\(/i;
const NUMBER_OR_LOGICAL = /^(?:[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|)$/i;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const OPERATORS: ReadonlySet<string> = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "%"]);

/** Which calls a call lifted over nothing may hold: a function permitted, and whether a call to it may answer a table. */
export interface ScalarCalls {
  readonly permits: (name: string) => boolean;
  readonly answersTable: (name: string, call: string) => boolean;
}

/** The name and arguments of `text` written as one whole call; null for any other text. */
function wholeCall(text: string): { name: string; args: string[] } | null {
  const written = text.trim();
  const name = CALLED.exec(written)?.[1];
  if (name === undefined || closingBracket(blankedLiterals(written), name.length) !== written.length - 1) return null;
  return { name, args: parseFunctionArgs(written.slice(name.length + 1, -1)) };
}

export function hasLiteralArgumentsOnly(call: string): boolean {
  return wholeCall(call)?.args.every((arg) => NUMBER_OR_LOGICAL.test(arg.trim())) === true;
}

/** Where a walk over a call's tokens stands: still permitted, at which offset, the open brackets (true for a call's),
 *  and whether the token before was a call's name. */
interface Walk {
  readonly permitted: boolean;
  readonly at: number;
  readonly brackets: readonly boolean[];
  readonly afterName: boolean;
}

export function isLiftedOverNothing(call: string, calls: ScalarCalls): boolean {
  const written = call.trim();
  const blanked = blankedLiterals(written);
  // Each call asks the registry about its whole extent, so a deeper nesting is refused before any is asked.
  if (deepestBracket(blanked) > MAX_BRACKET_DEPTH || wholeCall(written) === null) return false;
  const tokens = formulaTokens(written);
  const start: Walk = { permitted: true, at: 0, brackets: [], afterName: false };
  const end = tokens.reduce((walk, token, index) => (walk.permitted ? step(walk, token, tokens[index + 1], blanked, calls) : walk), start);
  return end.permitted && end.brackets.length === 0;
}

/** The walk past `token`, `next` the token after it, over `blanked`, the call's text with its literals blanked. */
function step(walk: Walk, token: FormulaToken, next: FormulaToken | undefined, blanked: string, calls: ScalarCalls): Walk {
  const past = { ...walk, at: walk.at + token.text.length, afterName: false };
  if (token.kind === "word" && next?.kind === "other" && next.text === "(")
    return { ...past, afterName: true, permitted: isScalarCallAt(blanked, walk.at, token.text, calls) };
  if (token.kind === "number" || (token.kind === "word" && LOGICAL.test(token.text))) return past;
  return token.kind === "other" ? { ...past, ...punctuated(walk, token.text) } : { ...past, permitted: false };
}

/** The open brackets past the bracket, comma or operator `char`, and whether it is permitted there. */
function punctuated({ brackets, afterName }: Walk, char: string): Pick<Walk, "brackets" | "permitted"> {
  if (char === "(") return { brackets: [...brackets, afterName], permitted: true };
  if (char === ")") return { brackets: brackets.slice(0, -1), permitted: brackets.length > 0 };
  return { brackets, permitted: char === "," ? brackets.at(-1) === true : OPERATORS.has(char) };
}

/** Whether the call named `name` starting at `at` in `blanked` is permitted: the whole text, or a call answering no table.
 *  Text anywhere refuses the whole call, so only a call written without any is asked about, as written. */
function isScalarCallAt(blanked: string, at: number, name: string, calls: ScalarCalls): boolean {
  if (!calls.permits(name)) return false;
  const close = closingBracket(blanked, at + name.length);
  return at === 0 || (close > at && !calls.answersTable(name, blanked.slice(at, close + 1)));
}
