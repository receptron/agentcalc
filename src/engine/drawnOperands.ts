/**
 * The operands of an expression over arrays with its one built-in call that draws anew counted among them, so a draw
 * answering one value is calculated once and spread over the elements, as any scalar operand is (`{1;2;3}*RAND()`).
 */
import { arrayOperands, type ArrayOperand, type CallNames } from "./arrayExpression";
import { answersAnew } from "./answersAlike";
import { mayNameReference } from "./rangeArguments";
import { type FormulaToken } from "./formulaTokens";
import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { isLogicalName } from "./boundNames";
import { isOnExcelGrid } from "./excelGrid";
import { isWrittenSheetPrefix } from "./sheetReference";

/** Whether `call` draws anew by its text, a draw or the clock called or handed to a helper by name, written only in
 *  PERMITTED tokens: text, numbers, operators and brackets, a built-in function called or handed over, a logical, a
 *  cell, a sheet's name naming a cell, and only literals in an array constant. Anything else (an unknown or workbook function, a defined name, a LET or LAMBDA, an error
 *  literal, a word run into another token) may hide what the text calls, so the call keeps its turn; this rejects some
 *  calls that would spread safely. */
function drawsByText(call: string, isBuiltIn: (name: string) => boolean): boolean {
  if (spacesSplitAName(call)) return false;
  const tokens = spokenTokens(call);
  const depths = braceDepths(tokens);
  if (depths === null) return false;
  const scan: Scan = { tokens, depths, callees: enclosingCallees(tokens), isBuiltIn };
  return tokens.every((_, at) => isPermittedToken(scan, at)) && tokens.some((_, at) => namesDraw(tokens, at));
}

/** A call's tokens, how deep in array constants each stands and the call whose bracket holds each. */
interface Scan {
  readonly tokens: readonly FormulaToken[];
  readonly depths: readonly number[];
  readonly callees: readonly string[];
  readonly isBuiltIn: (name: string) => boolean;
}

/** The name of the call whose bracket holds each token, in one pass; "" outside any call's bracket. */
function enclosingCallees(tokens: readonly FormulaToken[]): string[] {
  const open: string[] = [];
  return tokens.map((token, at) => {
    const callee = open.at(-1) ?? "";
    if (token.text === "(") open.push(tokens[at - 1]?.kind === "word" ? (tokens[at - 1]?.text.toUpperCase() ?? "") : "");
    if (token.text === ")") open.pop();
    return callee;
  });
}

/** Whether a space stands between a name and its `(` or beside a `!`, where the evaluator reads no call or reference. */
function spacesSplitAName(text: string): boolean {
  const tokens = evaluatorFormTokens(text);
  const nextSpoken = tokens.reduceRight<number[]>((after, token, at) => ((after[at] = isSpace(token) ? (after[at + 1] ?? tokens.length) : at), after), []);
  return tokens.some((token, at) => {
    if (!isSpace(token)) return false;
    const [before, next] = [tokens[at - 1], tokens[nextSpoken[at] ?? tokens.length]];
    return (before?.kind === "word" && next?.text === "(") || before?.text === "!" || next?.text === "!";
  });
}

const isSpace = (token: FormulaToken): boolean => token.kind === "other" && token.text.trim() === "";

/** `text`'s tokens without the spaces between them. */
const spokenTokens = (text: string): FormulaToken[] => evaluatorFormTokens(text).filter((token) => !isSpace(token));

const OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "%", "(", ")", ",", ";", "{", "}", ":", "!"]);
const BINDS_NAMES = /^(?:LET|LAMBDA)$/i;
const CELL = /^\$?[A-Z]+\$?\d+$/i;
const RUNS_INTO_WORD = new Set<FormulaToken["kind"]>(["word", "number", "text", "sheet"]);

function isPermittedToken({ tokens, depths, callees, isBuiltIn }: Scan, at: number): boolean {
  const { kind, text } = tokens[at] ?? { kind: "other", text: "" };
  if (kind === "word" && RUNS_INTO_WORD.has(tokens[at - 1]?.kind ?? "other")) return false;
  if ((depths[at] ?? 0) > 0 && text !== "}") return isConstantToken(tokens[at]);
  if (kind === "text" || kind === "number") return true;
  if (kind === "sheet") return tokens[at + 1]?.text === "!" && isWrittenSheetPrefix(`${text}!`);
  if (text === "!") return isSheetBefore(tokens, at) && isCellAt(tokens, at + 1);
  if (kind === "other") return OPERATORS.has(text);
  const handed = isHandedToHelper(tokens, at, callees[at] ?? "");
  return kind === "word" && isPermittedWord(text, wordPlace(tokens, at), isBuiltIn, handed);
}

/** How deep in array constants each token stands, or null when a brace closes none. */
function braceDepths(tokens: readonly FormulaToken[]): number[] | null {
  const depths = tokens.reduce<number[]>(
    (found, { text }, at) => {
      found.push((found[at] ?? 0) + (text === "{" ? 1 : text === "}" ? -1 : 0));
      return found;
    },
    [0],
  );
  return depths.every((depth) => depth >= 0) ? depths : null;
}

const CONSTANT_PUNCTUATION = new Set([",", ";", "-"]);
const isConstantToken = (token: FormulaToken | undefined): boolean =>
  token !== undefined &&
  (token.kind === "text" || token.kind === "number" || CONSTANT_PUNCTUATION.has(token.text) || (token.kind === "word" && isLogicalName(token.text)));

/** Whether a sheet's name (checked as a word in its place), not itself after a `!`, stands right before the `!` at `at`. */
const isSheetBefore = (tokens: readonly FormulaToken[], at: number): boolean =>
  (tokens[at - 1]?.kind === "sheet" || tokens[at - 1]?.kind === "word") && tokens[at - 2]?.text !== "!";

/** Whether a cell, not a function spelled like one, stands at `at`. */
const isCellAt = (tokens: readonly FormulaToken[], at: number): boolean =>
  tokens[at]?.kind === "word" && isCell(tokens[at]?.text ?? "") && tokens[at + 1]?.text !== "(";
const isCell = (word: string): boolean => CELL.test(word) && isOnExcelGrid(word.replaceAll("$", ""));

type WordPlace = "called" | "sheet" | "reference" | "alone";

/** Where the word at `at` stands: called, naming a sheet (not after another), inside a reference (beside `!` or `:`), or alone. */
function wordPlace(tokens: readonly FormulaToken[], at: number): WordPlace {
  const [previous, next] = [tokens[at - 1]?.text, tokens[at + 1]?.text];
  if (next === "(") return "called";
  if (next === "!" && previous !== "!") return "sheet";
  return previous === "!" || previous === ":" || next === ":" || next === "!" ? "reference" : "alone";
}

/** Whether `word` is PERMITTED in `place`; a function's name standing alone only when `handed` to a helper that calls it. */
function isPermittedWord(word: string, place: WordPlace, isBuiltIn: (name: string) => boolean, handed: boolean): boolean {
  const isBuiltInWord = (): boolean => ASCII_NAME.test(word) && isBuiltIn(word) && !BINDS_NAMES.test(word);
  if (place === "called") return isBuiltInWord();
  if (place === "sheet") return isWrittenSheetPrefix(`${word}!`);
  return isCell(word) || (place === "alone" && (isLogicalName(word) || (handed && isBuiltInWord())));
}

// The helpers that call a function handed to them by name; anywhere else a function's name is read as a value.
const CALLS_HANDED_FUNCTION = new Set(["MAP", "REDUCE", "SCAN", "BYROW", "BYCOL", "MAKEARRAY"]);

/** Whether the word at `at` is a whole argument of a helper that calls it (`REDUCE(1,{100},RANDBETWEEN)`). */
const isHandedToHelper = (tokens: readonly FormulaToken[], at: number, callee: string): boolean =>
  CALLS_HANDED_FUNCTION.has(callee) && [",", "("].includes(tokens[at - 1]?.text ?? "") && [",", ")"].includes(tokens[at + 1]?.text ?? "");

// The registry folds case past ASCII (`ABſ` finds ABS) where the evaluator calls no such name.
const ASCII_NAME = /^[A-Za-z_][A-Za-z0-9_.]*$/;

const namesDraw = (tokens: readonly FormulaToken[], at: number): boolean =>
  tokens[at]?.kind === "word" && wordPlace(tokens, at) !== "sheet" && answersAnew(tokens[at]?.text ?? "");

/** `names`, with a built-in call that draws by its text and cannot answer a reference, whose blank cell a value would
 *  read as 0, counted as an operand too. */
const countingDraws = (names: CallNames, isBuiltIn: (name: string) => boolean): CallNames => ({
  isCall: names.isCall,
  answersTable: (name, call) => names.answersTable(name, call) || (!mayNameReference(call) && drawsByText(call, isBuiltIn)),
});

const callsNothing = (text: string): boolean => spokenTokens(text).every((token, at, tokens) => token.text !== "(" || tokens[at - 1]?.kind !== "word");

/** The array operands of `formula`, with a drawing call `names` alone would not count marked `spreadDraw` when it is
 *  the only call in the formula read as one value: no other call is left to keep its turn before or after it, so a
 *  draw, an error or a chart is read in the order it was, and a failing draw is its error in its own place. */
export function operandsSpreadingDraws(formula: string, names: CallNames, isBuiltIn: (name: string) => boolean): ArrayOperand[] {
  const tableStarts = new Set(arrayOperands(formula, names).map(({ start }) => start));
  const operands = arrayOperands(formula, countingDraws(names, isBuiltIn));
  const draws = operands.filter(({ start }) => !tableStarts.has(start));
  const tables = operands.filter(({ start }) => tableStarts.has(start));
  const [draw] = draws;
  if (
    draw === undefined ||
    draws.length !== 1 ||
    !standsAlone(formula, draw.start) ||
    invokesAnAnswer(formula) ||
    !callsNothing(textBetween(formula, operands))
  )
    return tables;
  return operands.map((operand) => (tableStarts.has(operand.start) ? operand : { ...operand, spreadDraw: true }));
}

/** Whether the operand at `start` follows nothing or an operator, not a sheet's `!` or a token it would run into. */
function standsAlone(formula: string, start: number): boolean {
  const before = spokenTokens(formula.slice(0, start)).at(-1);
  return before === undefined || (before.kind === "other" && OPERATORS.has(before.text) && before.text !== "!");
}

/** Whether `text` calls what a bracket answers (`RAND()(1)`), which taking the operands out would hide. */
const invokesAnAnswer = (text: string): boolean => spokenTokens(text).some((token, at, tokens) => token.text === "(" && tokens[at - 1]?.text === ")");

/** `formula` with every operand taken out. */
const textBetween = (formula: string, operands: ArrayOperand[]): string =>
  operands.reduceRight((text, { start, end }) => text.slice(0, start) + text.slice(end), formula);
