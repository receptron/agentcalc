/**
 * Names bound by LET and by LAMBDA's parameters, written into a formula's text: each use of a name
 * is replaced by the text that stands for its value, and a call of a LAMBDA (`f(3)`,
 * `LAMBDA(x, x+1)(3)`) by the LAMBDA's body with each parameter replaced by its argument. Text in
 * quotes, sheet names and function names are left alone, and so is a nested LET or LAMBDA that binds
 * the same name again, from the point it does.
 */

import { EVALUATOR_FORM, type TextForm } from "./textForm";
import { errorLengthAt } from "./errorLiterals";
import { lineRangeOffsets } from "./sheetlessReferences";
import { DEFERRED_CALL, isValidName, matchedForm, OMITTED_ARGUMENT } from "./boundNames";
import { stripOuterParens } from "./outerParens";
import { answersNumber, bindsDrawOnce, calculatesOver, callsDraw, inOperandPlaces, isWholeText, LET_MOST_NAMES, namesDrawOrLet } from "./drawingArgument";
import { isFixedRowCellAt } from "./fixedRowColumn";
import { boundTextInPlace, standsBesideRangeOperator } from "./boundReferenceText";
import { characterBefore, characterBeforeSpaces, matchesStartingNames, NAME_CHARACTERS, NAME_SOURCE } from "./nameCharacters";
import { acceptsArgumentCount, exceedsLambdaParameters, isValidParameter, parameterOf, writtenParameter, type Parameter } from "./lambdaParameters";

const IDENTIFIER = new RegExp(`^${NAME_SOURCE}`, "u");
const IDENTIFIER_BEFORE = new RegExp(`[${NAME_CHARACTERS}$!'"]`, "u");

/** A LAMBDA written as text: its parameters and its body. */
export interface Lambda {
  params: Parameter[];
  body: string;
}

/** A LAMBDA as written, its parameters not yet read. */
export interface WrittenLambda {
  params: string[];
  body: string;
}

/** A name and what it stands for: text written in its place, or a LAMBDA, which a call inlines. With `keepsCalls`, a
 *  call of the name is left as written: a defined name spelled as a function is the name, and its call the function.
 *  With `keepsLineRanges`, an end of a column range spelled as the name (`A` of `A:A`) is left as the column. With
 *  `standsForReference`, the name spaced from a bracket after it (`x (y)`) is an intersection operand, not a call. */
export type Binding = (
  { name: string; text: string; keepsCalls?: boolean; standsForReference?: boolean } | { name: string; lambda: Lambda; bindsDraws?: boolean }
) & {
  keepsLineRanges?: boolean;
};

/** The first index from `from`, outside quoted text, at which `found` holds; -1 when there is none. */
function findOutsideQuotes(text: string, from: number, found: (index: number) => boolean, form: TextForm = EVALUATOR_FORM): number {
  const state = { index: from };
  while (state.index < text.length) {
    const char = text[state.index] ?? "";
    if (char === '"' || char === "'") {
      state.index = form.quotes(text, state.index);
      continue;
    }
    if (found(state.index)) return state.index;
    state.index += 1;
  }
  return -1;
}

/** Index just past the bracket that closes the one opening at `start`, skipping quoted text. */
function endOfBracket(text: string, start: number, form: TextForm = EVALUATOR_FORM): number {
  const depth = { value: 0 };
  const close = findOutsideQuotes(
    text,
    start,
    (index) => {
      const char = text[index];
      if (char === "(" || char === "{") depth.value += 1;
      return (char === ")" || char === "}") && --depth.value === 0;
    },
    form,
  );
  return close === -1 ? text.length : close + 1;
}

/** `inner` split on its top-level commas, each part trimmed. */
export function splitArguments(inner: string, form: TextForm = EVALUATOR_FORM): string[] {
  const commas: number[] = [];
  const state = { index: 0 };
  while (state.index < inner.length) {
    const char = inner[state.index] ?? "";
    if (char === '"' || char === "'") state.index = form.quotes(inner, state.index);
    else if (char === "(" || char === "{") state.index = endOfBracket(inner, state.index, form);
    else {
      if (char === ",") commas.push(state.index);
      state.index += 1;
    }
  }
  const starts = [0, ...commas.map((at) => at + 1)];
  return starts.map((start, index) => inner.slice(start, commas[index] ?? inner.length).trim());
}

/** The LAMBDA `text` is and nothing more, whatever its parameters are named, or null. */
export function writtenLambda(text: string, form: TextForm = EVALUATOR_FORM): WrittenLambda | null {
  const trimmed = text.trim();
  const match = /^LAMBDA\s*\(/i.exec(trimmed);
  if (!match) return null;
  const open = match[0].length - 1;
  if (endOfBracket(trimmed, open, form) !== trimmed.length) return null;
  const parts = splitArguments(trimmed.slice(open + 1, -1), form);
  const body = parts.at(-1);
  return body !== undefined && body !== "" ? { params: parts.slice(0, -1), body } : null;
}

/** Whether `text` is a LAMBDA with a parameter that is not a valid name (`LAMBDA(rc, rc)`). */
export const hasInvalidParameter = (text: string): boolean => !(writtenLambda(text)?.params.every(isValidParameter) ?? true);

/** Whether LET accepts binding `name` to `written`: a valid name, bound to no LAMBDA with a parameter that is not one. */
export const isAcceptedLetBinding = ({ name, written }: { name: string; written: string }): boolean => isValidName(name) && !hasInvalidParameter(written);

const isParameter = (parameter: Parameter | null): parameter is Parameter => parameter !== null;

/** The LAMBDA `text` is and nothing more, or null. Its parameters must be valid names, `[name]` for an optional one. */
export function parseLambda(text: string, form: TextForm = EVALUATOR_FORM): Lambda | null {
  const lambda = writtenLambda(text, form);
  const params = lambda?.params.map(parameterOf) ?? [];
  return lambda !== null && params.every(isParameter) ? { params, body: lambda.body } : null;
}

/** The LAMBDA `text` is, written without the brackets around it, or null when it is no LAMBDA. */
const loneLambda = (text: string, form: TextForm): string | null => {
  const lone = stripOuterParens(text, form.quotes);
  return writtenLambda(lone, form) === null ? null : lone;
};

/** A call's text for a LAMBDA's body: bracketed, unless it is a LAMBDA, which brackets would keep from being called. */
const asCalledText = (body: string, form: TextForm): string => loneLambda(body, form) ?? `(${body})`;

const sameName = (left: string, right: string): boolean => matchedForm(left) === matchedForm(right);

/** The arguments a call's brackets give a LAMBDA: empty brackets are one argument written empty, or none
 *  for a LAMBDA without parameters. */
const givenArguments = (lambda: Lambda, argumentTexts: string[]): string[] =>
  lambda.params.length === 0 && argumentTexts.length === 1 && argumentTexts[0] === "" ? [] : argumentTexts;

// A LAMBDA called with more arguments than it has parameters, or fewer with a required one left out, is
// #VALUE! where the call is written, so IFERROR around it still answers, as in Excel. So is a LAMBDA written with more
// parameters than a LAMBDA takes, called or not, whatever its parameters are named, as Excel documents. Bracketed, so
// a call that follows (`F(1, 2)(3)`) calls the error and answers #VALUE! rather than breaking the formula.
const REFUSED_CALL = "(#VALUE!)";
// A LAMBDA called with a parameter that is not a valid name is #NAME? where the call is written. Left uncalled it
// is #CALC!, as Excel records for `=LAMBDA(B1,x)`, so the call cannot fall through to the LAMBDA's own answer.
const INVALID_PARAMETER = "#NAME?";

// An argument passed on through another call is already bracketed, and bracketing it again at every level grows
// the text with the recursion depth, which the evaluator reads ever more slowly.
const bracketedOnce = (argument: string, form: TextForm): string => `(${stripOuterParens(argument, form.quotes)})`;

/** A LAMBDA's body with each parameter replaced by the bracketed argument written for it, a parameter left
 *  out by the omitted call, or null when the LAMBDA does not take that many arguments or has too many parameters
 *  (a defined name's LAMBDA, written in by its call before the formula is read). */
function inlinedCall(lambda: Lambda, writtenArguments: string[], form: TextForm, bindsDraws = false): string | null {
  if (exceedsLambdaParameters(lambda.params.length)) return null;
  const argumentTexts = givenArguments(lambda, writtenArguments);
  if (!acceptsArgumentCount(lambda.params, argumentTexts.length)) return null;
  const bindings = lambda.params.map(({ name }, index): Binding => ({ name, text: bracketedOnce(argumentTexts[index] || OMITTED_ARGUMENT, form) }));
  const drawn = bindsDraws ? drawnArguments(lambda, argumentTexts, form) : [];
  if (drawn.length === 0) return asCalledText(substituteNames(lambda.body, bindings, form), form);
  const written = bindings.filter((_, index) => !drawn.includes(index));
  const bound = drawn.flatMap((index) => [lambda.params[index]?.name ?? "", stripOuterParens(argumentTexts[index] ?? "", form.quotes)]);
  return `(LET(${[...bound, substituteNames(lambda.body, written, form)].join(", ")}))`;
}

// A character no formula holds, written for a parameter to see whether an argument names it.
const PARAMETER_MARK = "\u0000";

/** Whether `text` uses any of `lambda`'s parameter names. */
const namesParameter = (text: string, lambda: Lambda, form: TextForm): boolean =>
  lambda.params.some(({ name }) => substituteName(text, { name, text: PARAMETER_MARK }, form).includes(PARAMETER_MARK));

/** Whether `lambda` names two of its parameters alike, the later one standing for the name. */
const namesParameterTwice = (lambda: Lambda): boolean => new Set(lambda.params.map(({ name }) => name.toUpperCase())).size < lambda.params.length;

/** Whether `lambda`'s body uses the parameter at `index` only as an operand of a value operator. */
const usesAsOperand = (lambda: Lambda, index: number, form: TextForm): boolean =>
  inOperandPlaces(substituteName(lambda.body, { name: lambda.params[index]?.name ?? "", text: PARAMETER_MARK }, form), PARAMETER_MARK, form.quotes);

/** The positions of the arguments a call of `lambda` binds once, as LET binds them (drawingArgument.ts); none where a LET
 *  would read otherwise than the arguments written in: a drawing argument it cannot bind, which would then draw out of
 *  turn, too many names for one LET, a body calling a function or answering other than a number, two parameters named alike,
 *  or an argument naming a parameter, which a LET around the body would rebind. */
function drawnArguments(lambda: Lambda, argumentTexts: readonly string[], form: TextForm): number[] {
  const drawn = argumentTexts.flatMap((text, index) => (callsDraw(text, form.quotes) ? [index] : []));
  if (drawn.length === 0 || drawn.length > LET_MOST_NAMES || !drawn.every((index) => bindsDrawOnce(argumentTexts[index] ?? "", form.quotes))) return [];
  const calculates = calculatesOver(
    lambda.body,
    lambda.params.map(({ name }) => name),
    form.quotes,
  );
  if (!calculates || !answersNumber(lambda.body, form.quotes) || namesParameterTwice(lambda)) return [];
  if (!drawn.every((index) => usesAsOperand(lambda, index, form))) return [];
  return argumentTexts.some((text) => namesParameter(text, lambda, form)) ? [] : drawn;
}

/** The name a LET or LAMBDA argument in a name's position binds (`[y]` binds y). */
const boundNameOf = (arg: string): string => parameterOf(arg)?.name ?? arg;

/** The arguments of a nested LET or LAMBDA with `binding` written in, up to where it binds the name again. */
function nestedBindingArguments(callName: string, args: string[], binding: Binding, form: TextForm): string[] {
  const isLambda = sameName(callName, "LAMBDA");
  const rebinds = (index: number): boolean => {
    const arg = args[index] ?? "";
    const isNamePosition = isLambda ? index < args.length - 1 : index % 2 === 0 && index < args.length - 1;
    return isNamePosition && sameName(boundNameOf(arg), binding.name);
  };
  const firstRebinding = args.findIndex((_, index) => rebinds(index));
  // A call inside a nested scope may land anywhere its LET or LAMBDA is read, so its draws are written in as before.
  const inner = "lambda" in binding ? { ...binding, bindsDraws: false } : binding;
  return args.map((arg, index) => {
    const isNamePosition = isLambda ? index < args.length - 1 : index % 2 === 0 && index < args.length - 1;
    // A LET's value for the name it binds again is still read with the outer name; what follows is not.
    const shadowed = firstRebinding !== -1 && index > firstRebinding + (isLambda ? 0 : 1);
    if (isNamePosition || shadowed) return arg;
    return substituteName(arg, inner, form);
  });
}

/** What replaces a call `name(…)` written at `start`, and where the call ends; null when it is not one to rewrite. */
function rewrittenCall(text: string, start: number, name: string, binding: Binding, form: TextForm): { replacement: string; end: number } | null {
  const open = text.indexOf("(", start + name.length);
  const end = endOfBracket(text, open, form);
  const args = splitArguments(text.slice(open + 1, end - 1), form);
  if ("lambda" in binding && sameName(name, binding.name)) {
    // An argument's own calls land inside this call, not where their text stands alone.
    const inArgument = { ...binding, bindsDraws: false };
    const inlined = inlinedCall(
      binding.lambda,
      args.map((arg) => substituteName(arg, inArgument, form)),
      form,
      binding.bindsDraws === true && isWholeText(text, start, end),
    );
    return { replacement: inlined ?? REFUSED_CALL, end };
  }
  if ("text" in binding && sameName(name, binding.name) && binding.keepsCalls !== true && !holdsCallableName(binding.text)) {
    return {
      replacement: calledBoundText(
        binding.text,
        args.map((arg) => substituteName(arg, binding, form)),
        form,
      ),
      end,
    };
  }
  if (sameName(name, "LET") || sameName(name, "LAMBDA")) {
    const nested = nestedBindingArguments(name, args, binding, form);
    // A scope left as written keeps its spelling, so the cell's formula still reads as the one written.
    const unchanged = nested.every((arg, index) => arg === args[index]);
    return { replacement: unchanged ? text.slice(start, end) : `${text.slice(start, open + 1)}${nested.join(", ")})`, end };
  }
  return null;
}

const LAMBDA_WRITTEN = /(?<![A-Za-z0-9_.])LAMBDA\s*\(/gi;
const writesLambda = (text: string): boolean => matchesStartingNames(text, LAMBDA_WRITTEN).length > 0;

/** What a call of a name bound to `text` (not a function's name) is written as: the bracketed text called, which the
 *  evaluator reads (a reference called is #REF!, a value #VALUE!). When both the text and an argument hold a LAMBDA
 *  the call is deferred until it is evaluated: a LAMBDA handed itself (`g(g, n-1)`) would be inlined without end,
 *  and IF evaluates only the branch it takes. A LAMBDA loses its brackets there, or a recursion adds a pair a level. */
const calledBoundText = (text: string, argumentTexts: string[], form: TextForm): string =>
  writesLambda(text) && argumentTexts.some(writesLambda)
    ? `${DEFERRED_CALL}(${[text, ...argumentTexts].map((written) => loneLambda(written, form) ?? written).join(", ")})`
    : `(${text})(${argumentTexts.join(", ")})`;

/** A bare name, bracketed or not (`SUM`, `(SUM)`): what a name bound to a function's name is written as. */
const BARE_NAME = new RegExp(String.raw`^(?:\(\s*(${NAME_SOURCE})\s*\)|(${NAME_SOURCE}))$`, "u");

/** The name `text` is when it is nothing but one (`(SUM)` is `SUM`), or null. */
export const bareName = (text: string): string | null => {
  const match = BARE_NAME.exec(text.trim());
  return match?.[1] ?? match?.[2] ?? null;
};

/** Whether `text` is a name a call of the name bound to it calls instead (`f(1,2)` with f bound to `SUM` is `SUM(1,2)`). */
const holdsCallableName = (text: string): boolean => {
  const called = bareName(text);
  return called !== null && isValidName(called);
};

/** A use of `identifier` with `binding` written in: the bound text, the name a bound function's name is called
 *  by (`f(1,2)` with f bound to `SUM` is `SUM(1,2)`), or the identifier as it was. */
function writtenUse(identifier: string, isCall: boolean, after: string, binding: Binding, besideRange: boolean): string {
  if (!sameName(identifier, binding.name) || after.startsWith("!")) return identifier;
  if ("lambda" in binding) return isCall ? identifier : `LAMBDA(${[...binding.lambda.params.map(writtenParameter), binding.lambda.body].join(", ")})`;
  if (!isCall) return boundTextInPlace(binding.text, besideRange);
  if (binding.keepsCalls === true) return identifier;
  return holdsCallableName(binding.text) ? (bareName(binding.text) ?? identifier) : identifier;
}

/** Where quoted text or an error literal (`#N/A`, whose letters are no name) starting at `index` ends, or null. */
function endOfVerbatim(text: string, index: number, form: TextForm): number | null {
  const char = text[index];
  if (char === '"' || char === "'") return form.quotes(text, index);
  const errorLength = char === "#" ? errorLengthAt(text, index) : 0;
  return errorLength > 0 ? index + errorLength : null;
}

const NO_OFFSETS: ReadonlySet<number> = new Set();

/** Whether `identifier`, bound to a reference and spaced from the bracket after it, is an intersection operand there:
 *  a reference is never called, so the space is Excel's intersection operator. A name spelled as a function keeps its
 *  call (`keepsCalls`). */
const intersectsReference = (identifier: string, after: string, binding: Binding): boolean =>
  /^\s+\(/.test(after) && "text" in binding && binding.standsForReference === true && binding.keepsCalls !== true && sameName(identifier, binding.name);

/** `text` with `binding` written in. */
export function substituteName(text: string, binding: Binding, form: TextForm = EVALUATOR_FORM): string {
  const pieces: string[] = [];
  const state = { index: 0 };
  const columns = binding.keepsLineRanges === true ? lineRangeOffsets(text, form.tokens) : NO_OFFSETS;
  while (state.index < text.length) {
    const before = characterBefore(text, state.index);
    const isName = !IDENTIFIER_BEFORE.test(before) && !columns.has(state.index) && !isFixedRowCellAt(text, state.index);
    const identifier = isName ? IDENTIFIER.exec(text.slice(state.index))?.[0] : undefined;
    const verbatimEnd = endOfVerbatim(text, state.index, form);
    if (verbatimEnd !== null || identifier === undefined) {
      const end = verbatimEnd ?? state.index + 1;
      pieces.push(text.slice(state.index, end));
      state.index = end;
      continue;
    }
    const after = text.slice(state.index + identifier.length);
    const isCall = /^\s*\(/.test(after) && !intersectsReference(identifier, after, binding);
    const call = isCall ? rewrittenCall(text, state.index, identifier, binding, form) : null;
    if (call) {
      pieces.push(call.replacement);
      state.index = call.end;
      continue;
    }
    const besideRange = standsBesideRangeOperator(text, state.index, after);
    pieces.push(writtenUse(identifier, isCall, after, binding, besideRange));
    state.index += identifier.length;
  }
  return pieces.join("");
}

/** `text` with each binding written in, the latest first, so a name bound twice takes its latest value. */
export const substituteNames = (text: string, bindings: readonly Binding[], form: TextForm = EVALUATOR_FORM): string =>
  bindings.toReversed().reduce((written, binding) => substituteName(written, binding, form), text);

/** Where the first `LAMBDA(…)` written outside quotes starts, from `from`, or -1. */
function nextLambda(text: string, from: number): number {
  return findOutsideQuotes(text, from, (index) => !IDENTIFIER_BEFORE.test(characterBefore(text, index)) && /^LAMBDA\s*\(/i.test(text.slice(index)));
}

const CALLS_A_BRACKET = new RegExp(String.raw`^[${NAME_CHARACTERS}$!'")\]]$`, "u");

/** Whether the bracket opening at `open` groups an expression, rather than holding a call's arguments. */
const isGroupingBracket = (text: string, open: number): boolean => !CALLS_A_BRACKET.test(characterBeforeSpaces(text, open));

/** `text` with each grouping bracket that holds nothing but a LAMBDA and is called written without it:
 *  `(LAMBDA(x, x))(1)` is `LAMBDA(x, x)(1)`. */
export function unbracketCalledLambdas(text: string): string {
  const state = { text, from: 0 };
  for (;;) {
    const open = findOutsideQuotes(state.text, state.from, (index) => state.text[index] === "(" && isGroupingBracket(state.text, index));
    if (open === -1) return state.text;
    const end = endOfBracket(state.text, open);
    const inner = stripOuterParens(state.text.slice(open, end));
    const called = state.text[end] === "(" && writtenLambda(inner) !== null;
    state.text = called ? state.text.slice(0, open) + inner + state.text.slice(end) : state.text;
    state.from = called ? open : open + 1;
  }
}

/** `text` with every `LAMBDA(…)(…)` call replaced by the LAMBDA's body over the arguments, or by
 *  #VALUE! when it does not take those arguments. A LAMBDA not called is left as written; brackets
 *  around a LAMBDA, and a LAMBDA a call answers, do not keep it from being called. Only `isCellFormula` text, read
 *  by no caller, binds a call's draws once (drawingArgument.ts). */
export const inlineLambdaCalls = (text: string, isCellFormula = false): string =>
  inlinedFrom(overLimitLambdasRefused(unbracketCalledLambdas(text)), 0, isCellFormula && !namesDrawOrLet(text, EVALUATOR_FORM.quotes));

/** `text` with each LAMBDA written with more parameters than a LAMBDA takes, and the call written right after it,
 *  written as #VALUE! before anything reads it as a LAMBDA, a function value or a call. */
function overLimitLambdasRefused(text: string): string {
  const pieces: string[] = [];
  const state = { from: 0 };
  overLimitLambdas(text)
    .toSorted((left, right) => left.start - right.start)
    .forEach(({ start, end }) => {
      if (start < state.from) return;
      pieces.push(text.slice(state.from, start), REFUSED_CALL);
      state.from = text[end] === "(" ? endOfBracket(text, end) : end;
    });
  pieces.push(text.slice(state.from));
  return pieces.join("");
}

/** Where a LAMBDA is written in a formula: its first character and the index past its closing bracket. */
interface LambdaSpan {
  start: number;
  end: number;
}

/** A bracket open while `text` is read: the LAMBDA it belongs to (its start, or -1), how many commas it holds at its
 *  own level, and whether anything is written after the last of them. */
interface OpenBracket {
  lambdaStart: number;
  commas: number;
  lastArgumentWritten: boolean;
}

/** Where each LAMBDA written with more parameters than a LAMBDA takes starts and ends, read in one pass, quotes skipped:
 *  a formula can nest or line up thousands of LAMBDAs. */
function overLimitLambdas(text: string): LambdaSpan[] {
  const found: LambdaSpan[] = [];
  const brackets: OpenBracket[] = [];
  const state = { index: 0 };
  while (state.index < text.length) state.index = pastCharacter(text, state.index, brackets, found);
  return found;
}

const LAMBDA_OPENING = /LAMBDA\s*\(/iy;

/** The index of the bracket of a `LAMBDA(` written at `index`, or -1. */
function lambdaBracketAt(text: string, index: number): number {
  if (IDENTIFIER_BEFORE.test(characterBefore(text, index))) return -1;
  LAMBDA_OPENING.lastIndex = index;
  return LAMBDA_OPENING.test(text) ? LAMBDA_OPENING.lastIndex - 1 : -1;
}

/** Closes the innermost bracket at `index`, noting it in `found` when it closes a LAMBDA with too many parameters. */
function closeBracket(index: number, brackets: OpenBracket[], found: LambdaSpan[]): void {
  const closed = brackets.pop();
  if (closed === undefined || closed.lambdaStart === -1 || !closed.lastArgumentWritten) return;
  if (exceedsLambdaParameters(closed.commas)) found.push({ start: closed.lambdaStart, end: index + 1 });
}

/** Counts the character at `index` toward the innermost bracket's arguments. */
function countIn(innermost: OpenBracket | undefined, char: string): void {
  if (innermost === undefined) return;
  if (char === ",") Object.assign(innermost, { commas: innermost.commas + 1, lastArgumentWritten: false });
  else if (char.trim() !== "") innermost.lastArgumentWritten = true;
}

/** Reads the character at `index` into `brackets`, noting in `found` a LAMBDA it closes that has too many parameters;
 *  the index after it, past a quoted text or a `LAMBDA(` it starts. */
function pastCharacter(text: string, index: number, brackets: OpenBracket[], found: LambdaSpan[]): number {
  const char = text[index] ?? "";
  if (char === ")" || char === "}") {
    closeBracket(index, brackets, found);
    return index + 1;
  }
  countIn(brackets.at(-1), char);
  if (char === '"' || char === "'") return EVALUATOR_FORM.quotes(text, index);
  const lambdaBracket = char === "L" || char === "l" ? lambdaBracketAt(text, index) : -1;
  if (lambdaBracket === -1 && char !== "(" && char !== "{") return index + 1;
  brackets.push({ lambdaStart: lambdaBracket === -1 ? -1 : index, commas: 0, lastArgumentWritten: false });
  return (lambdaBracket === -1 ? index : lambdaBracket) + 1;
}

// A loop rather than a recursion per LAMBDA: a formula can hold more LAMBDAs than the stack has frames.
function inlinedFrom(text: string, from: number, bindsDraws: boolean): string {
  const state = { text, from };
  for (;;) {
    const step = inlinedStep(state.text, state.from, bindsDraws);
    if (step === null) return state.text;
    Object.assign(state, step);
  }
}

/** `text` with the first LAMBDA from `from` inlined if it is called, and where to look next; null when there is none. */
function inlinedStep(text: string, from: number, bindsDraws: boolean): { text: string; from: number } | null {
  const start = nextLambda(text, from);
  if (start === -1) return null;
  const open = text.indexOf("(", start);
  const close = endOfBracket(text, open);
  const written = text.slice(start, close);
  const lambda = parseLambda(written);
  if (text[close] !== "(" || writtenLambda(written) === null) return { text, from: open + 1 };
  const end = endOfBracket(text, close);
  const placed = bindsDraws && isWholeText(text, start, end);
  const inlined = lambda ? (inlinedCall(lambda, splitArguments(text.slice(close + 1, end - 1)), EVALUATOR_FORM, placed) ?? REFUSED_CALL) : INVALID_PARAMETER;
  const calledAfter = text[end] === "(" ? endOfBracket(text, end) : end;
  return { text: text.slice(0, start) + splicedCall(inlined, text.slice(end, calledAfter)) + text.slice(calledAfter), from: start };
}

/** An inlined call and the call written right after it. The arguments written in can make a LAMBDA the formula did not
 *  hold (`LAMBDA(fn, fn(…))(LAMBDA)`): refused here. A call that answers the refusal takes the next call with it, as a
 *  called #VALUE! answers #VALUE!, so that call's arguments are never read. */
function splicedCall(inlined: string, calledAfter: string): string {
  if (calledAfter !== "" && answersRefusal(overLimitLambdasRefused(inlined))) return REFUSED_CALL;
  return overLimitLambdasRefused(inlined + calledAfter);
}

const answersRefusal = (text: string): boolean => stripOuterParens(text) === stripOuterParens(REFUSED_CALL);
