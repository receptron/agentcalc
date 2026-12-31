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
import { argumentStarts } from "./argumentStarts";
import { parseFunctionArgs } from "./expressionText";
import { enclosingCalls, isSpace, spokenTokens, type EnclosingCall } from "./tokenCallees";
import { withPlainLetsWritten } from "./plainLetsWritten";
import { functionRegistry } from "./registry";
import { takesArgumentCount } from "./functionArity";
import { cellFormulaTexts } from "./cellFormulaTexts";
import { drawsOnlyIn } from "./operandAlone";

/** Whether `call` draws anew by its text, a draw or the clock called or handed to a helper by name, written only in
 *  PERMITTED tokens: text, numbers, operators and brackets, a built-in function called or handed over, a logical, a
 *  cell, a sheet's name naming a cell, and only literals in an array constant. Anything else (an unknown or workbook function, a defined name, a LET or LAMBDA, an error
 *  literal, a word run into another token) may hide what the text calls, so the call keeps its turn; this rejects some
 *  calls that would spread safely. A call drawing only through LETs that pass a plain reference counts where
 *  `drawsThroughPlainLets` permits it. */
function drawsByText(call: string, isBuiltIn: (name: string) => boolean): boolean {
  return scansAsDraw(call, isBuiltIn) || drawsThroughPlainLets(call, isBuiltIn);
}

/** Whether `text` draws by its tokens alone, each one PERMITTED (`drawsByText`). */
function scansAsDraw(text: string, isBuiltIn: (name: string) => boolean): boolean {
  if (spacesSplitAName(text)) return false;
  const tokens = spokenTokens(text);
  const depths = braceDepths(tokens);
  if (depths === null) return false;
  const scan: Scan = { tokens, depths, callees: enclosingCalls(tokens), isBuiltIn };
  return tokens.every((_, at) => isPermittedToken(scan, at)) && tokens.some((_, at) => namesDraw(tokens, at));
}

/** Whether `call` draws by its text once each LET passing a plain reference is read as that reference
 *  (plainLetsWritten.ts): PERMITTED only in the shape of an aggregate or rounding of it lifted over one table, where
 *  every range operator in it and in the cell formula joins two cells (nothing is a computed range end), and the cell
 *  formula, written and evaluated, writes it once and holds past it one table at most (`liftedOverOneTable`), and
 *  otherwise only cells, values, operators and calls in `READ_ONCE_BESIDE` (`drawsOnlyIn`), so no other draw, held
 *  decision, choice, catcher or outer lift draws around it or evaluates it again. Anything else keeps its turn, as on
 *  main; this rejects some formulas that would spread safely. */
function drawsThroughPlainLets(call: string, isBuiltIn: (name: string) => boolean): boolean {
  const scanned = withPlainLetsWritten(call, takesLetArguments);
  if (scanned === call || !rangesJoinCells(spokenTokens(scanned)) || !scansAsDraw(scanned, isBuiltIn)) return false;
  const formulas = cellFormulaTexts();
  return formulas.length > 0 && formulas.every((formula) => liftedOverOneTable(formula, call) && drawsOnlyIn(formula, call, READ_ONCE_BESIDE));
}

// Calls that read each argument once, decide nothing, answer no reference and make no table: what may stand beside it.
const READ_ONCE_BESIDE: ReadonlySet<string> = new Set(["SUM", "COUNT", "COUNTA", "MAX", "MIN", "AVERAGE", "PRODUCT", "ABS", "INT", "ROUND"]);

/** Whether `formula` joins two cells at each range operator and writes past `operand` at most one table: one range or
 *  one array constant. */
function liftedOverOneTable(formula: string, operand: string): boolean {
  const tokens = spokenTokens(formula.split(operand).join("0"));
  const tables = tokens.filter(({ text }) => text === ":" || text === "{").length;
  return rangesJoinCells(tokens) && tables <= 1;
}

/** Whether every range operator among `tokens` stands between two cells. */
const rangesJoinCells = (tokens: readonly FormulaToken[]): boolean =>
  tokens.every((token, at) => token.text !== ":" || (isCellAt(tokens, at - 1) && isCellAt(tokens, at + 1)));

/** Whether LET takes `count` arguments, as it is registered. */
function takesLetArguments(count: number): boolean {
  const definition = functionRegistry.get("LET");
  return definition !== undefined && takesArgumentCount(definition, count);
}

/** A call's tokens, how deep in array constants each stands and the call whose bracket holds each. */
interface Scan {
  readonly tokens: readonly FormulaToken[];
  readonly depths: readonly number[];
  readonly callees: readonly EnclosingCall[];
  readonly isBuiltIn: (name: string) => boolean;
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

const OPERATORS = new Set(["+", "-", "*", "/", "^", "&", "=", "<", ">", "%", "(", ")", ",", ";", "{", "}", ":", "!"]);
const BINDS_NAMES = /^(?:LET|LAMBDA)$/i;
const CELL = /^\$?[A-Z]+\$?\d+$/i;
const RUNS_INTO_WORD = new Set<FormulaToken["kind"]>(["word", "number", "text", "sheet"]);
// A completed operand a word written right after would run into, as it would into a number.
const ENDS_OPERAND = new Set([")", "}", "%"]);
const runsIntoWord = (token: FormulaToken | undefined): boolean => token !== undefined && (RUNS_INTO_WORD.has(token.kind) || ENDS_OPERAND.has(token.text));

function isPermittedToken({ tokens, depths, callees, isBuiltIn }: Scan, at: number): boolean {
  const { kind, text } = tokens[at] ?? { kind: "other", text: "" };
  if ((kind === "word" || kind === "sheet") && runsIntoWord(tokens[at - 1])) return false;
  if ((depths[at] ?? 0) > 0 && text !== "}") return isConstantToken(tokens[at]);
  if (kind === "text" || kind === "number") return true;
  if (kind === "sheet") return tokens[at + 1]?.text === "!" && isWrittenSheetPrefix(`${text}!`);
  if (text === "!") return isSheetBefore(tokens, at) && isCellAt(tokens, at + 1);
  if (kind === "other") return OPERATORS.has(text);
  const handed = isHandedToHelper(tokens, at, callees[at]);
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

// Where each helper takes the function it calls, as its last argument; anywhere else a function's name is read as a value.
const CALLBACK_PLACE = new Map([
  ["MAP", 1],
  ["REDUCE", 2],
  ["SCAN", 2],
  ["BYROW", 1],
  ["BYCOL", 1],
  ["MAKEARRAY", 2],
]);

/** Whether the word at `at` is the whole last argument of a helper that calls it there (`REDUCE(1,{100},RANDBETWEEN)`). */
function isHandedToHelper(tokens: readonly FormulaToken[], at: number, enclosing: EnclosingCall | undefined): boolean {
  const callbackPlace = CALLBACK_PLACE.get(enclosing?.callee ?? "");
  if (callbackPlace === undefined || enclosing === undefined || tokens[at - 1]?.text !== "," || tokens[at + 1]?.text !== ")") return false;
  return enclosing.place === callbackPlace || (enclosing.callee === "MAP" && enclosing.place > callbackPlace);
}

const DRAWS = /^(?:RAND|RANDBETWEEN|RANDARRAY)$/i;

/** The offsets in `text` of each drawing function handed by name to a helper that calls it, as its whole callback
 *  argument (`REDUCE(1,{100},RANDBETWEEN)`); a name standing anywhere else is a value, not a draw. */
export function handedDrawStarts(text: string): Set<number> {
  const tokens = evaluatorFormTokens(text);
  const starts = tokens.reduce<number[]>((offsets, { text: piece }, at) => (offsets.push((offsets[at] ?? 0) + piece.length), offsets), [0]);
  const spoken = tokens.flatMap((token, at) => (isSpace(token) ? [] : [{ token, start: starts[at] ?? 0 }]));
  const spokenTokens = spoken.map(({ token }) => token);
  const callees = enclosingCalls(spokenTokens);
  const handed = spoken.filter(({ token }, at) => token.kind === "word" && DRAWS.test(token.text) && isHandedToHelper(spokenTokens, at, callees[at]));
  return new Set(handed.map(({ start }) => start));
}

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
 *  the only call in the formula read as one value: no other scalar call is left to keep its turn before or after it,
 *  so its draw, error or chart keeps its order among the scalar calls, the operands being read in written order
 *  (arrayEvaluation.ts), and a failing draw is its error in its own place. */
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
  return before === undefined || (before.kind === "other" && OPERATORS.has(before.text) && before.text !== "!" && !runsIntoWord(before));
}

/** Whether `text` calls what a bracket answers (`RAND()(1)`), which taking the operands out would hide. */
const invokesAnAnswer = (text: string): boolean => spokenTokens(text).some((token, at, tokens) => token.text === "(" && tokens[at - 1]?.text === ")");

/** `formula` with every operand taken out. */
const textBetween = (formula: string, operands: ArrayOperand[]): string =>
  operands.reduceRight((text, { start, end }) => text.slice(0, start) + text.slice(end), formula);

/** The operands a call over arrays, named `name` and written `call`, is lifted over (`lifted`, its tables), with the
 *  one drawing call among its arguments, as `operandsSpreadingDraws` marks it in an expression, added as its whole
 *  argument and marked `spreadDraw`: drawn once and spread over every element, as the same draw bound by LET is. Only
 *  where that argument holds no table and `keepsWhole` says the call's own reading keeps its value, so a lift that falls
 *  back to that reading does not draw it again. A choosing function, which reads a branch only for the elements that
 *  take it, keeps `lifted` as it is. */
export function liftedSpreadingDraws(name: string, call: string, lifted: ArrayOperand[], scan: SpreadScan): ArrayOperand[] {
  const open = call.indexOf("(");
  if (lifted.length === 0 || !READS_NUMBERS_IN_ORDER.has(name) || open === -1) return lifted;
  const spread = operandsSpreadingDraws(call.slice(open + 1, call.lastIndexOf(")")), scan.names, scan.isBuiltIn).map((operand) => shifted(operand, open + 1));
  const tableStarts = new Set(lifted.map(({ start }) => start));
  const tables = spread.filter(({ spreadDraw }) => spreadDraw !== true);
  const draw = spread.find(({ spreadDraw }) => spreadDraw === true);
  const keepsTables = tables.length === lifted.length && tables.every(({ start }) => tableStarts.has(start));
  const readsAgain = (): boolean => tables.every(({ kind, text }) => kind !== "call" || scan.readsAgain(text));
  const whole = keepsTables && draw !== undefined && readsAgain() ? wholeArgument(call, draw, tables) : null;
  return whole !== null && scan.keepsWhole(whole.text) ? [...tables, whole].sort((one, other) => one.start - other.start) : lifted;
}

/** Functions whose handler reads every argument as a number in written order, stopping only at one that fails
 *  (mathematical.ts `overNumbers`, more-mathematical.ts `ofNumbers`): given numbers before the draw, every element reads
 *  it. Other handlers check an argument before reading the draw, or read later ones first (RATIONAL, VALUETOTEXT, BASE),
 *  so they are not listed. */
const READS_NUMBERS_IN_ORDER: ReadonlySet<string> = new Set([
  ...["ROUND", "ROUNDUP", "ROUNDDOWN", "FLOOR", "CEILING", "POWER", "MOD", "TRUNC", "LOG"],
  ...["QUOTIENT", "MROUND", "COMBIN", "COMBINA", "PERMUT", "ATAN2"],
]);

/** What `liftedSpreadingDraws` scans a call with: its call names, which names are built in, and whether the call's own
 *  reading keeps a whole argument's drawn value. */
export interface SpreadScan {
  names: CallNames;
  isBuiltIn: (name: string) => boolean;
  keepsWhole: (text: string) => boolean;
  /** Whether a table's call, read again where the lift falls back to the call's own reading, answers alike. */
  readsAgain: (text: string) => boolean;
}

/** The argument of `call` holding `draw`, as an operand drawn once; null where it also holds a table, is not found, or an
 *  argument before it is not exactly one table, whose elements are then read for numbers. */
function wholeArgument(call: string, draw: ArrayOperand, tables: ArrayOperand[]): ArrayOperand | null {
  const starts = argumentStarts(call) ?? [];
  const args = parseFunctionArgs(call.slice(call.indexOf("(") + 1, -1));
  const at = starts.findIndex((start, index) => start <= draw.start && draw.end <= start + (args[index]?.length ?? 0));
  const [start, text] = [starts[at], args[at]];
  if (start === undefined || text === undefined) return null;
  const end = start + text.length;
  const tablesBefore = starts.slice(0, at).every((before, index) => isTableArgument(args[index] ?? "", before, tables));
  const inside = tables.some((table) => table.start < end && table.end > start);
  return tablesBefore && !inside ? { kind: "call", start, end, text, spreadDraw: true } : null;
}

/** Whether `arg`, starting at `start`, is exactly one of `tables`. */
const isTableArgument = (arg: string, start: number, tables: ArrayOperand[]): boolean =>
  tables.some((table) => table.start === start && table.end === start + arg.length);

/** `operand` moved `by` characters on. */
const shifted = (operand: ArrayOperand, by: number): ArrayOperand => ({ ...operand, start: operand.start + by, end: operand.end + by });
