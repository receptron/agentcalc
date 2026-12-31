/**
 * Function values, as text rules. A function's name written without a call (`SUM`) is a function value,
 * as an uncalled LAMBDA is: used as a value it is #VALUE!, and IF, CHOOSE, INDEX, LET and the LAMBDA
 * helpers pass it on. A call of IF or CHOOSE among whose choices is a function calls the chosen one. A call of
 * a reference is #REF!, and a call of a value that holds no function #VALUE!.
 */

import { stripOuterParens } from "./outerParens";
import { endOfStringLiteral } from "./expressionText";
import { parseLambda, writtenLambda } from "./nameBinding";
import { isPlainLiteral } from "./drawnChoiceDecider";
import { isLoneLiteral } from "./stringLiterals";
import { isConstantCalculation } from "./operatorLambdaBody";
import { parameterOf } from "./lambdaParameters";
import { calledTextKind, isBareName, nextNonSpace, writtenNames, type WrittenName } from "./calledText";
import { isOnExcelGrid } from "./excelGrid";
import { CALLED_VALUE, DEFERRED_CALL } from "./boundNames";
import { endBeforeSpaces, isNameSpelling } from "./nameCharacters";

/** Whether a name is a function's, as the registry knows it. */
export type IsFunctionName = (name: string) => boolean;

interface Bracket {
  open: number;
  close: number;
  /** The name called by this bracket, null for a grouping bracket or an array constant. */
  callee: string | null;
  commas: number[];
}

interface Span {
  start: number;
  end: number;
}

/** A formula's text as these rules read it: its names and its brackets, also by where each opens, which bracket
 *  is the innermost around each position, and which bracket holds each. */
interface Scanned {
  text: string;
  names: WrittenName[];
  brackets: Bracket[];
  openingAt: ReadonlyMap<number, Bracket>;
  innermostAt: readonly (Bracket | undefined)[];
  holderOf: ReadonlyMap<Bracket, Bracket | undefined>;
}

const VALUE_ERROR_TEXT = "#VALUE!";
const REF_ERROR_TEXT = "#REF!";
const OPERATOR = /[-+*/^&=<>%]/;
const CELL_ONLY = /^\$?[A-Za-z]{1,3}\$?\d+$/;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const FUTURE_PREFIX = /^_XL(?:FN|WS)\./;
// Each rewrite of a call site shortens the text or settles a site, so this many steps is never reached in practice.
const MAX_CALL_REWRITES = 1000;

// A call written right after a closing bracket or a cell reference (`)(`, `A1(`); a function such as LOG10 matches too.
const MAY_CALL_VALUE = /\)\(|[A-Za-z]\$?\d+\(/;

const calleeKey = (name: string): string => name.toUpperCase().replace(FUTURE_PREFIX, "");

/** Every bracket in `text` outside quoted text, `(` and `{` (an array constant calls nothing), with the name
 *  it calls and its top-level commas. */
function bracketsOf(text: string, names: readonly WrittenName[]): Bracket[] {
  const calleeAt = new Map(names.filter((written) => written.callOpen !== -1).map((written) => [written.callOpen, written.name]));
  const [found, open]: [Bracket[], Bracket[]] = [[], []];
  const state = { at: 0 };
  while (state.at < text.length) {
    const char = text[state.at] ?? "";
    if (char === '"' || char === "'") {
      state.at = endOfStringLiteral(text, state.at);
      continue;
    }
    if (char === "(" || char === "{")
      open.push({ open: state.at, close: text.length, callee: char === "(" ? (calleeAt.get(state.at) ?? null) : null, commas: [] });
    if (char === ",") open.at(-1)?.commas.push(state.at);
    const closed = char === ")" || char === "}" ? open.pop() : undefined;
    if (closed) found.push({ ...closed, close: state.at });
    state.at += 1;
  }
  return found;
}

/** For each position of `text` (its end included), the innermost of `brackets` that opens before it and closes at or
 *  after it; and for each bracket, the bracket holding it. The brackets nest, as bracketsOf pairs them. */
function nesting(text: string, brackets: readonly Bracket[]): Pick<Scanned, "innermostAt" | "holderOf"> {
  const byOpen = brackets.toSorted((left, right) => left.open - right.open);
  const open: Bracket[] = [];
  const holderOf = new Map<Bracket, Bracket | undefined>();
  const next = { index: 0 };
  const innermostAt = Array.from({ length: text.length + 1 }, (_, at) => {
    while ((open.at(-1)?.close ?? at) < at) open.pop();
    while ((byOpen[next.index]?.open ?? at) < at) {
      const bracket = byOpen[next.index];
      if (bracket) {
        holderOf.set(bracket, open.at(-1));
        open.push(bracket);
      }
      next.index += 1;
    }
    return open.at(-1);
  });
  return { innermostAt, holderOf };
}

/** `bracket` and the brackets holding it, innermost first. */
function outwardFrom(scanned: Scanned, bracket: Bracket | undefined): Bracket[] {
  const chain: Bracket[] = [];
  const step = { bracket };
  while (step.bracket) {
    chain.push(step.bracket);
    step.bracket = scanned.holderOf.get(step.bracket);
  }
  return chain;
}

const scan = (text: string): Scanned => {
  const names = writtenNames(text);
  const brackets = bracketsOf(text, names);
  return { text, names, brackets, openingAt: new Map(brackets.map((bracket) => [bracket.open, bracket])), ...nesting(text, brackets) };
};

/** The texts of a bracket's top-level arguments. */
const argumentTexts = (text: string, bracket: Bracket): string[] =>
  [bracket.open, ...bracket.commas].map((from, index) => text.slice(from + 1, bracket.commas[index] ?? bracket.close));

/** The names a LET or LAMBDA call binds: a LET's every other argument before its calculation, a LAMBDA's parameters. */
function boundBy(text: string, bracket: Bracket): string[] {
  const callee = calleeKey(bracket.callee ?? "");
  if (callee !== "LET" && callee !== "LAMBDA") return [];
  const args = argumentTexts(text, bracket).slice(0, -1);
  const names = callee === "LET" ? args.filter((_, index) => index % 2 === 0) : args;
  return names.map((written) => (parameterOf(written)?.name ?? written.trim()).toUpperCase());
}

/** Whether `name` at `at` is bound by a LET or LAMBDA around it. */
const isBoundAt = (scanned: Scanned, at: number, name: string): boolean =>
  outwardFrom(scanned, scanned.innermostAt[at]).some((bracket) => at < bracket.close && boundBy(scanned.text, bracket).includes(name.toUpperCase()));

/** The span of the uncalled, valid LAMBDA written at `written`, or null. */
function uncalledLambda({ text, openingAt }: Scanned, written: WrittenName): Span | null {
  if (written.callOpen === -1 || calleeKey(written.name) !== "LAMBDA") return null;
  const bracket = openingAt.get(written.callOpen);
  if (!bracket || text[bracket.close + 1] === "(") return null;
  const span = { start: written.start, end: bracket.close + 1 };
  return parseLambda(text.slice(span.start, span.end)) ? span : null;
}

/** The function values written in the text: bare function names nothing binds, and uncalled LAMBDAs. */
function functionValueAtoms(scanned: Scanned, isFunctionName: IsFunctionName): Span[] {
  return scanned.names.flatMap((written) => {
    const lambda = uncalledLambda(scanned, written);
    if (lambda) return [lambda];
    const isValue = isBareName(written) && isFunctionName(written.name) && !isBoundAt(scanned, written.start, written.name);
    return isValue ? [{ start: written.start, end: written.end }] : [];
  });
}

const previousNonSpace = (text: string, before: number): number => endBeforeSpaces(text, before) - 1;

/** `span` widened over grouping brackets that hold nothing else: `((SUM))`. */
function operandSpan(scanned: Scanned, span: Span): Span {
  const { text, openingAt } = scanned;
  const before = previousNonSpace(text, span.start);
  const group = text[before] === "(" ? openingAt.get(before) : undefined;
  if (!group || group.callee !== null || nextNonSpace(text, span.end) !== group.close) return span;
  return operandSpan(scanned, { start: group.open, end: group.close + 1 });
}

const KEEPS_EVERY_ARGUMENT = new Set([
  "LET",
  "LAMBDA",
  DEFERRED_CALL,
  "IFERROR",
  "IFNA",
  "MAP",
  "REDUCE",
  "SCAN",
  "BYROW",
  "BYCOL",
  "MAKEARRAY",
  "RESAMPLE",
  "GROUPBY",
  "PIVOTBY",
  "ROLLING",
  "BOOTSTRAP.CI",
  "CURVEFIT",
  "EXPANDING",
  "ROLLING2",
  "PERMUTATION.TEST",
  "DERIV.TEXT",
  "INTEG.TEXT",
  "TAYLOR",
  "ODE.SOLVE",
  "ODE.BVP",
  "INTEGRATE",
  "INTEGRATE2",
  "ROOT",
  "DERIVATIVE",
  "MINIMIZE",
  "MAXIMIZE",
  "MINIMIZE.SCALAR",
  "MAXIMIZE.SCALAR",
  "SOLVE.SYSTEM",
  "NSUM",
  "NPRODUCT",
  "INVLAPLACE",
]);
const KEEPS_FIRST_ARGUMENT = new Set([
  "INDEX",
  "TYPE",
  "ERROR.TYPE",
  "ISERROR",
  "ISERR",
  "ISNA",
  "ISNUMBER",
  "ISTEXT",
  "ISNONTEXT",
  "ISLOGICAL",
  "ISBLANK",
  "ISREF",
  "ISOMITTED",
]);
const KEEPS_CHOICES = new Set(["IF", "CHOOSE", "SWITCH"]);

/** Whether a function given a function value as its `index`th argument passes it on or looks at it, rather than reading a value. */
export function keepsFunctionValue(callee: string, index: number): boolean {
  const key = calleeKey(callee);
  if (KEEPS_EVERY_ARGUMENT.has(key)) return true;
  if (KEEPS_FIRST_ARGUMENT.has(key)) return index === 0;
  if (KEEPS_CHOICES.has(key)) return index >= 1;
  return key === "IFS" && index % 2 === 1;
}

/** The innermost bracket holding `span`. */
const enclosingBracket = (scanned: Scanned, span: Span): Bracket | undefined =>
  outwardFrom(scanned, scanned.innermostAt[span.start]).find((bracket) => span.end <= bracket.close);

/** How many of `commas`, in order, come before `at`. */
function commasBefore(commas: readonly number[], at: number): number {
  const range = { low: 0, high: commas.length };
  while (range.low < range.high) {
    const middle = (range.low + range.high) >> 1;
    if ((commas[middle] ?? at) < at) range.low = middle + 1;
    else range.high = middle;
  }
  return range.low;
}

const STACKS = new Set(["HSTACK", "VSTACK"]);
/** The argument of GROUPBY and PIVOTBY that takes a function, or a vector of them. */
const FUNCTION_SLOT: Readonly<Record<string, number>> = { GROUPBY: 2, PIVOTBY: 3 };

/** The span of a call: its name and its brackets. */
const callSpan = (call: Bracket, callee: string): Span => ({ start: call.open - callee.length, end: call.close + 1 });

/** Whether `call` is an HSTACK or VSTACK written as GROUPBY's or PIVOTBY's function argument, or inside
 *  one: a vector of functions, so the functions in it are kept. */
const isFunctionVector = (scanned: Scanned, call: Bracket): boolean =>
  call.callee !== null && STACKS.has(calleeKey(call.callee)) && slotsFunctionVector(scanned, callSpan(call, call.callee));

/** Whether `span` is all that a grouping bracket holds. */
const isAloneIn = (text: string, span: Span, group: Bracket): boolean =>
  text[group.open] === "(" && previousNonSpace(text, span.start) === group.open && nextNonSpace(text, span.end) === group.close;

/** Whether a stack at `span` is the function argument, alone in brackets or inside a stack that is. */
function slotsFunctionVector(scanned: Scanned, span: Span): boolean {
  const outer = enclosingBracket(scanned, span);
  if (!outer) return false;
  if (outer.callee === null) return isAloneIn(scanned.text, span, outer) && slotsFunctionVector(scanned, { start: outer.open, end: outer.close + 1 });
  if (STACKS.has(calleeKey(outer.callee))) return slotsFunctionVector(scanned, callSpan(outer, outer.callee));
  return FUNCTION_SLOT[calleeKey(outer.callee)] === commasBefore(outer.commas, span.start);
}

/** Whether the function value at `span` is used as a value: beside an operator, or given to a function that reads values. */
function isUsedAsValue(scanned: Scanned, span: Span): boolean {
  const { text } = scanned;
  const [before, after] = [text[previousNonSpace(text, span.start)] ?? "", text[nextNonSpace(text, span.end)] ?? ""];
  if (OPERATOR.test(before) || OPERATOR.test(after)) return true;
  const call = enclosingBracket(scanned, span);
  if (!call?.callee || !"(,".includes(before || " ") || !",)".includes(after || " ")) return false;
  // A name a LET or LAMBDA binds may stand for a LAMBDA, given the function value as its argument.
  if (isBoundAt(scanned, call.open, call.callee)) return false;
  if (isFunctionVector(scanned, call)) return false;
  return !keepsFunctionValue(call.callee, commasBefore(call.commas, span.start));
}

const spanKey = (span: Span): string => `${span.start}:${span.end}`;

/** The bounds that more than one span of `spans` has. */
function twinBounds(spans: readonly Span[]): Set<string> {
  const byBounds = new Map<string, Set<Span>>();
  spans.forEach((span) => byBounds.set(spanKey(span), (byBounds.get(spanKey(span)) ?? new Set<Span>()).add(span)));
  return new Set([...byBounds].filter(([, alike]) => alike.size > 1).map(([key]) => key));
}

/** The spans another of `spans` holds: in order of start, longest first, a span ending no later than the furthest end
 *  before it lies inside that one; spans of the same bounds hold each other. */
function heldSpans(spans: readonly Span[]): Set<Span> {
  const twins = twinBounds(spans);
  const ordered = [...new Set(spans)].toSorted((left, right) => left.start - right.start || right.end - left.end);
  const reach = { end: -Infinity };
  return new Set(
    ordered.filter((span) => {
      const held = span.end <= reach.end || twins.has(spanKey(span));
      reach.end = Math.max(reach.end, span.end);
      return held;
    }),
  );
}

/** The outermost of `spans`, none inside another. */
const outermost = (spans: readonly Span[]): Span[] => {
  const held = heldSpans(spans);
  return spans.filter((span) => !held.has(span));
};

/** `text` with each of `spans` (none overlapping) replaced by `replacement`. */
function replaced(text: string, spans: readonly Span[], replacement: string): string {
  const pieces: string[] = [];
  const kept = spans
    .toSorted((left, right) => left.start - right.start)
    .reduce((from, span) => {
      pieces.push(text.slice(from, span.start), replacement);
      return span.end;
    }, 0);
  pieces.push(text.slice(kept));
  return pieces.join("");
}

/** Whether any name written could be a function value: a bare function name, or a LAMBDA. */
const mayHoldFunctionValue = (names: readonly WrittenName[], isFunctionName: IsFunctionName): boolean =>
  names.some((written) => calleeKey(written.name) === "LAMBDA" || (isBareName(written) && isFunctionName(written.name)));

/** `text` with each function value used as a value written as #VALUE!. */
export function functionValueUsesWritten(text: string, isFunctionName: IsFunctionName): string {
  if (!mayHoldFunctionValue(writtenNames(text), isFunctionName)) return text;
  const scanned = scan(text);
  const used = functionValueAtoms(scanned, isFunctionName)
    .map((atom) => operandSpan(scanned, atom))
    .filter((span) => isUsedAsValue(scanned, span));
  return used.length === 0 ? text : replaced(text, outermost(used), VALUE_ERROR_TEXT);
}

/** Whether `text` is nothing but a function's name, bracketed or not (`SUM`, `(sum)`). */
export function isBareFunctionName(text: string, isFunctionName: IsFunctionName): boolean {
  const name = stripOuterParens(text);
  return isNameSpelling(name) && !CELL_ONLY.test(name) && !LOGICAL.test(name) && isFunctionName(name);
}

/** Whether `text` is a function value: a function's name or a valid LAMBDA, not called. */
export const isFunctionValueText = (text: string, isFunctionName: IsFunctionName): boolean =>
  isBareFunctionName(text, isFunctionName) || parseLambda(stripOuterParens(text)) !== null;

/** Whether `text` is a LAMBDA a choice may be called as: a valid one, or one whose parameters are each spelled as a name
 *  (`rc`, `[I1]`) though not valid and whose body is a literal, or, `besideFunction`, a constant calculation
 *  (`isConstantCalculation`). Its call is #NAME? where the valid twin's is that value, both values no argument reaches; a
 *  parameter holding a sheet or a union, or any other body, could be read where the twin's is not, so such a LAMBDA reads
 *  as no LAMBDA, as before. */
function isChoosableLambda(text: string, besideFunction: boolean): boolean {
  const lambda = writtenLambda(text);
  if (lambda === null) return false;
  if (parseLambda(text) !== null) return true;
  return lambda.params.every(isSpelledAsName) && (isLiteralBody(lambda.body.trim()) || (besideFunction && isConstantCalculation(lambda.body)));
}

const OPTIONAL_SPELLING = /^\[\s*(.*?)\s*\]$/s;

/** Whether a parameter as written, out of an optional one's brackets, is spelled as a name. */
const isSpelledAsName = (written: string): boolean => isNameSpelling(OPTIONAL_SPELLING.exec(written.trim())?.[1] ?? written.trim());

/** Whether `body` is a number, TRUE or FALSE, or one double-quoted text literal in either text form. */
const isLiteralBody = (body: string): boolean => isPlainLiteral(body) || (body.startsWith('"') && isLoneLiteral(body));

/** Whether `text` is a cell on Excel's grid (`A1`, `$B$2`, `LOG10`): a reference, though a function may have its name. */
const isGridCell = (text: string): boolean => CELL_ONLY.test(text) && isOnExcelGrid(text);

/** Whether `text` is a name that is not a reference or a logical (`SUM`, `f`, `XYZ1`). */
const isPlainName = (text: string): boolean => isNameSpelling(text) && !LOGICAL.test(text) && !isGridCell(text);

/** Whether a choice of IF or CHOOSE can be called by writing the call after it: a name or a valid LAMBDA. */
function isCallableChoice(choice: string): boolean {
  return isPlainName(choice) || parseLambda(choice) !== null;
}

/** Whether a choice of IF or CHOOSE with the call written straight after it is called: one `isCallableChoice` takes,
 *  or a choosable LAMBDA, `besideFunction` telling whether another choice is a function's name nothing binds there. A
 *  choice read any other way, bound or held uncalled, takes only what `isCallableChoice` does. */
const isWrittenCallChoice =
  (besideFunction: boolean): IsCallable =>
  (choice) =>
    isCallableChoice(choice) || isChoosableLambda(choice, besideFunction);

/** Whether a choice of the IF or CHOOSE at `called` is a function's name no LET or LAMBDA around it binds. */
function isBesideFunction(scanned: Scanned, called: Bracket, choices: readonly string[], isFunctionName: IsFunctionName): boolean {
  // Its call stays written as `NAME(...)`, a bracket as deep as the twin's `(constant)` where #NAME? holds none; readers cap bracket depth.
  return choices.some((choice) => isBareFunctionName(choice, isFunctionName) && !isBoundAt(scanned, called.open, stripOuterParens(choice)));
}

/** Which choices a call is handed to as written. */
type IsCallable = (choice: string) => boolean;

/** A choice of IF or CHOOSE called: a name or LAMBDA with the call written after it, a reference #REF!, a value that
 *  holds no function LAMBDA.CALLED (its error, else #VALUE!); null for anything else, which may answer a function. */
function calledChoice(text: string, callText: string, isFunctionName: IsFunctionName, isCallable: IsCallable): string | null {
  const choice = stripOuterParens(text);
  // An empty choice is the value 0, and calling it is #VALUE!.
  if (choice === "") return VALUE_ERROR_TEXT;
  if (isGridCell(choice)) return REF_ERROR_TEXT;
  if (isCallable(choice)) return `${choice}${callText}`;
  const kind = calledTextKind(choice, isFunctionName);
  return kind === "reference" ? REF_ERROR_TEXT : kind === "value" ? `${CALLED_VALUE}(${choice})` : null;
}

/** IF's two branches (a missing one is FALSE) or CHOOSE's choices; null for any other call. */
function choicesOf(key: string, args: readonly string[]): string[] | null {
  if (key === "IF" && (args.length === 2 || args.length === 3)) return [args[1] ?? "", args[2] ?? "FALSE"];
  return key === "CHOOSE" && args.length >= 2 ? args.slice(1) : null;
}

/** IF's or CHOOSE's choices each called, when one is a name, cell or LAMBDA; else null, as when a choice
 *  may answer a function some other way. */
function calledChoices(callee: string, args: readonly string[], callText: string, isFunctionName: IsFunctionName, isCallable: IsCallable): string[] | null {
  const choices = choicesOf(calleeKey(callee), args);
  if (choices === null || !choices.some((choice) => isGridCell(stripOuterParens(choice)) || isCallable(stripOuterParens(choice)))) return null;
  const called = choices.map((choice) => calledChoice(choice, callText, isFunctionName, isCallable));
  return called.every((choice) => choice !== null) ? called.filter((choice) => choice !== null) : null;
}

/** A call site: a call written after a closing bracket or after a cell reference. */
interface CallSite {
  /** Where what is called starts: the callee's name, the grouping bracket, or the reference. */
  start: number;
  /** The bracket of what is called, absent for a reference. */
  called?: Bracket;
  /** The call's own bracket. */
  call: Bracket;
}

/** The call site whose call bracket opens at `open`, or null when nothing is called there. */
function callSiteAt({ text, names, brackets, openingAt }: Scanned, open: number, isFunctionName: IsFunctionName): CallSite | null {
  const call = openingAt.get(open);
  if (!call) return null;
  const reference = names.find((written) => written.callOpen === open && written.end === open && written.isReference && !isFunctionName(written.name));
  if (reference) return { start: reference.start, call };
  const called = text[open - 1] === ")" ? brackets.find((bracket) => bracket.close === open - 1 && text[bracket.open] === "(") : undefined;
  if (!called) return null;
  const callee = called.callee === null ? undefined : names.find((written) => written.callOpen === called.open);
  return { start: callee?.start ?? called.open, called, call };
}

/** The text a call site is rewritten as, or null when it is left as written. */
function rewrittenSite(scanned: Scanned, site: CallSite, isFunctionName: IsFunctionName): string | null {
  const { text } = scanned;
  const callText = text.slice(site.call.open, site.call.close + 1);
  if (!site.called) return REF_ERROR_TEXT;
  const { called } = site;
  const chosen = called.callee === null ? null : choicesCalled(scanned, called, callText, isFunctionName);
  if (chosen !== null) return chosen;
  const inner = stripOuterParens(text.slice(called.callee === null ? called.open : site.start, called.close + 1));
  if (called.callee === null && isUnbracketable(inner, isFunctionName)) return `${inner}${callText}`;
  // A name a LET or LAMBDA around binds may stand for a function; what it is is known only once it is written in.
  if (holdsBoundName(scanned, { start: site.start, end: called.close + 1 })) return null;
  const kind = calledTextKind(inner, isFunctionName);
  return kind === "other" ? null : kind === "reference" ? REF_ERROR_TEXT : `${CALLED_VALUE}(${inner})`;
}

/** IF or CHOOSE of functions called: the call handed to each choice; null when `called` is not one. */
function choicesCalled(scanned: Scanned, called: Bracket, callText: string, isFunctionName: IsFunctionName): string | null {
  const callee = called.callee ?? "";
  const args = argumentTexts(scanned.text, called);
  const besideFunction = isBesideFunction(scanned, called, choicesOf(calleeKey(callee), args) ?? [], isFunctionName);
  const choices = calledChoices(callee, args, callText, isFunctionName, isWrittenCallChoice(besideFunction));
  return choices === null ? null : `${callee}(${[(args[0] ?? "").trim(), ...choices].join(", ")})`;
}

/** Whether a name written inside `span` is bound by a LET or LAMBDA around it. */
const holdsBoundName = (scanned: Scanned, span: Span): boolean =>
  scanned.names.some((written) => span.start <= written.start && written.end <= span.end && isBoundAt(scanned, written.start, written.name));

/** IF's or CHOOSE's choices when `text` is nothing but a call of one whose choices a call can be handed to; else null. */
function handedChoices(text: string, isFunctionName: IsFunctionName): string[] | null {
  const call = text.trim();
  const scanned = scan(call);
  const outer = scanned.brackets.find((bracket) => bracket.close === call.length - 1 && bracket.callee !== null);
  const callee = outer ? scanned.names.find((written) => written.callOpen === outer.open) : undefined;
  if (outer === undefined || callee?.start !== 0) return null;
  const args = argumentTexts(call, outer);
  return calledChoices(outer.callee ?? "", args, "()", isFunctionName, isCallableChoice) === null ? null : choicesOf(calleeKey(outer.callee ?? ""), args);
}

/** Whether `text` is nothing but a call of IF or CHOOSE with a function among its choices, the rest ones a call can
 *  be handed to (`IF(c, ABS, SUM)`, `IF(c, ABS, 5)`); a cell among plain values is no function. */
export function choosesCallables(text: string, isFunctionName: IsFunctionName): boolean {
  return handedChoices(text, isFunctionName)?.some((choice) => isFunctionValueText(choice, isFunctionName)) ?? false;
}

/** Whether a bracketed text that is called loses its brackets: a name, a LAMBDA, or IF/CHOOSE of functions. */
const isUnbracketable = (inner: string, isFunctionName: IsFunctionName): boolean => isCallableChoice(inner) || handedChoices(inner, isFunctionName) !== null;

/** The next call site from `from` on that is rewritten, with its rewrite, or null when there is none. */
function nextRewrite(text: string, from: number, isFunctionName: IsFunctionName): { site: CallSite; replacement: string } | null {
  const scanned = scan(text);
  const sites = scanned.brackets
    .filter((bracket) => bracket.open >= from && text[bracket.open] === "(")
    .toSorted((left, right) => left.open - right.open)
    .map((bracket) => callSiteAt(scanned, bracket.open, isFunctionName));
  const rewrites = sites.flatMap((site) => {
    const replacement = site ? rewrittenSite(scanned, site, isFunctionName) : null;
    return site && replacement !== null ? [{ site, replacement }] : [];
  });
  return rewrites[0] ?? null;
}

/** `text` with each call of something other than a function rewritten: IF/CHOOSE of functions hands the call to
 *  each choice, a bracketed name or IF/CHOOSE loses its brackets, a reference called is #REF!, a value that holds
 *  no function called is #VALUE!. */
export function calledValuesWritten(text: string, isFunctionName: IsFunctionName): string {
  if (!MAY_CALL_VALUE.test(text)) return text;
  const state = { text, from: 0 };
  Array.from({ length: MAX_CALL_REWRITES }).some(() => {
    const rewrite = nextRewrite(state.text, state.from, isFunctionName);
    if (rewrite === null) return true;
    const { site, replacement } = rewrite;
    state.text = state.text.slice(0, site.start) + replacement + state.text.slice(site.call.close + 1);
    state.from = site.start;
    return false;
  });
  return state.text;
}
