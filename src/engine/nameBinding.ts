/**
 * Names bound by LET and by LAMBDA's parameters, written into a formula's text: each use of a name
 * is replaced by the text that stands for its value, and a call of a LAMBDA (`f(3)`,
 * `LAMBDA(x, x+1)(3)`) by the LAMBDA's body with each parameter replaced by its argument. Text in
 * quotes, sheet names and function names are left alone, and so is a nested LET or LAMBDA that binds
 * the same name again, from the point it does.
 */

import { isEscapedAt } from "./escapes";
import { errorLengthAt } from "./errorLiterals";
import { lineRangeOffsets } from "./sheetlessReferences";
import { DEFERRED_CALL, isValidName, OMITTED_ARGUMENT } from "./boundNames";
import { stripOuterParens } from "./outerParens";
import { characterBefore, matchesStartingNames, NAME_CHARACTERS, NAME_SOURCE } from "./nameCharacters";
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
 *  With `keepsLineRanges`, an end of a column range spelled as the name (`A` of `A:A`) is left as the column. */
export type Binding = ({ name: string; text: string; keepsCalls?: boolean } | { name: string; lambda: Lambda }) & { keepsLineRanges?: boolean };

/** Index just past the quoted text opening at `start` (either quote), honouring `\` escapes. */
function endOfQuoted(text: string, start: number): number {
  const quote = text[start];
  // By UTF-16 unit, as the callers index: a quote is never half of a surrogate pair.
  const state = { index: start + 1 };
  while (state.index < text.length && !(text[state.index] === quote && !isEscapedAt(text, state.index))) state.index += 1;
  return Math.min(state.index + 1, text.length);
}

/** The first index from `from`, outside quoted text, at which `found` holds; -1 when there is none. */
function findOutsideQuotes(text: string, from: number, found: (index: number) => boolean): number {
  const state = { index: from };
  while (state.index < text.length) {
    const char = text[state.index] ?? "";
    if (char === '"' || char === "'") {
      state.index = endOfQuoted(text, state.index);
      continue;
    }
    if (found(state.index)) return state.index;
    state.index += 1;
  }
  return -1;
}

/** Index just past the bracket that closes the one opening at `start`, skipping quoted text. */
function endOfBracket(text: string, start: number): number {
  const depth = { value: 0 };
  const close = findOutsideQuotes(text, start, (index) => {
    const char = text[index];
    if (char === "(" || char === "{") depth.value += 1;
    return (char === ")" || char === "}") && --depth.value === 0;
  });
  return close === -1 ? text.length : close + 1;
}

/** `inner` split on its top-level commas, each part trimmed. */
export function splitArguments(inner: string): string[] {
  const commas: number[] = [];
  const state = { index: 0 };
  while (state.index < inner.length) {
    const char = inner[state.index] ?? "";
    if (char === '"' || char === "'") state.index = endOfQuoted(inner, state.index);
    else if (char === "(" || char === "{") state.index = endOfBracket(inner, state.index);
    else {
      if (char === ",") commas.push(state.index);
      state.index += 1;
    }
  }
  const starts = [0, ...commas.map((at) => at + 1)];
  return starts.map((start, index) => inner.slice(start, commas[index] ?? inner.length).trim());
}

/** The LAMBDA `text` is and nothing more, whatever its parameters are named, or null. */
export function writtenLambda(text: string): WrittenLambda | null {
  const trimmed = text.trim();
  const match = /^LAMBDA\s*\(/i.exec(trimmed);
  if (!match) return null;
  const open = match[0].length - 1;
  if (endOfBracket(trimmed, open) !== trimmed.length) return null;
  const parts = splitArguments(trimmed.slice(open + 1, -1));
  const body = parts.at(-1);
  return body !== undefined && body !== "" ? { params: parts.slice(0, -1), body } : null;
}

/** Whether `text` is a LAMBDA with a parameter that is not a valid name (`LAMBDA(rc, rc)`). */
export const hasInvalidParameter = (text: string): boolean => !(writtenLambda(text)?.params.every(isValidParameter) ?? true);

const isParameter = (parameter: Parameter | null): parameter is Parameter => parameter !== null;

/** The LAMBDA `text` is and nothing more, or null. Its parameters must be valid names, `[name]` for an optional one. */
export function parseLambda(text: string): Lambda | null {
  const lambda = writtenLambda(text);
  const params = lambda?.params.map(parameterOf) ?? [];
  return lambda !== null && params.every(isParameter) ? { params, body: lambda.body } : null;
}

/** The LAMBDA `text` is, written without the brackets around it, or null when it is no LAMBDA. */
const loneLambda = (text: string): string | null => {
  const lone = stripOuterParens(text);
  return writtenLambda(lone) === null ? null : lone;
};

/** A call's text for a LAMBDA's body: bracketed, unless it is a LAMBDA, which brackets would keep from being called. */
const asCalledText = (body: string): string => loneLambda(body) ?? `(${body})`;

const sameName = (left: string, right: string): boolean => left.toUpperCase() === right.toUpperCase();

/** The arguments a call's brackets give a LAMBDA: empty brackets are one argument written empty, or none
 *  for a LAMBDA without parameters. */
const givenArguments = (lambda: Lambda, argumentTexts: string[]): string[] =>
  lambda.params.length === 0 && argumentTexts.length === 1 && argumentTexts[0] === "" ? [] : argumentTexts;

// A LAMBDA called with more arguments than it has parameters, or fewer with a required one left out, is
// #VALUE! where the call is written, so IFERROR around it still answers, as in Excel. So is a LAMBDA written with more
// parameters than a LAMBDA takes, called or not, whatever its parameters are named, as Excel documents.
const WRONG_ARGUMENT_COUNT = "#VALUE!";
// Bracketed, so a call of it is a value called and answers #VALUE!, not its arguments' errors.
const REFUSED_LAMBDA = `(${WRONG_ARGUMENT_COUNT})`;
// A LAMBDA called with a parameter that is not a valid name is #NAME? where the call is written. Left uncalled it
// is #CALC!, as Excel records for `=LAMBDA(B1,x)`, so the call cannot fall through to the LAMBDA's own answer.
const INVALID_PARAMETER = "#NAME?";

// An argument passed on through another call is already bracketed, and bracketing it again at every level grows
// the text with the recursion depth, which the evaluator reads ever more slowly.
const bracketedOnce = (argument: string): string => `(${stripOuterParens(argument)})`;

/** A LAMBDA's body with each parameter replaced by the bracketed argument written for it, a parameter left
 *  out by the omitted call, or null when the LAMBDA does not take that many arguments or has too many parameters
 *  (a defined name's LAMBDA, written in by its call before the formula is read). */
function inlinedCall(lambda: Lambda, writtenArguments: string[]): string | null {
  if (exceedsLambdaParameters(lambda.params.length)) return null;
  const argumentTexts = givenArguments(lambda, writtenArguments);
  if (!acceptsArgumentCount(lambda.params, argumentTexts.length)) return null;
  const bindings = lambda.params.map(({ name }, index): Binding => ({ name, text: bracketedOnce(argumentTexts[index] || OMITTED_ARGUMENT) }));
  return asCalledText(substituteNames(lambda.body, bindings));
}

/** The name a LET or LAMBDA argument in a name's position binds (`[y]` binds y). */
const boundNameOf = (arg: string): string => parameterOf(arg)?.name ?? arg;

/** The arguments of a nested LET or LAMBDA with `binding` written in, up to where it binds the name again. */
function nestedBindingArguments(callName: string, args: string[], binding: Binding): string[] {
  const isLambda = sameName(callName, "LAMBDA");
  const rebinds = (index: number): boolean => {
    const arg = args[index] ?? "";
    const isNamePosition = isLambda ? index < args.length - 1 : index % 2 === 0 && index < args.length - 1;
    return isNamePosition && sameName(boundNameOf(arg), binding.name);
  };
  const firstRebinding = args.findIndex((_, index) => rebinds(index));
  return args.map((arg, index) => {
    const isNamePosition = isLambda ? index < args.length - 1 : index % 2 === 0 && index < args.length - 1;
    // A LET's value for the name it binds again is still read with the outer name; what follows is not.
    const shadowed = firstRebinding !== -1 && index > firstRebinding + (isLambda ? 0 : 1);
    if (isNamePosition || shadowed) return arg;
    return substituteName(arg, binding);
  });
}

/** What replaces a call `name(…)` written at `start`, and where the call ends; null when it is not one to rewrite. */
function rewrittenCall(text: string, start: number, name: string, binding: Binding): { replacement: string; end: number } | null {
  const open = text.indexOf("(", start + name.length);
  const end = endOfBracket(text, open);
  const args = splitArguments(text.slice(open + 1, end - 1));
  if ("lambda" in binding && sameName(name, binding.name)) {
    const inlined = inlinedCall(
      binding.lambda,
      args.map((arg) => substituteName(arg, binding)),
    );
    return { replacement: inlined ?? WRONG_ARGUMENT_COUNT, end };
  }
  if ("text" in binding && sameName(name, binding.name) && binding.keepsCalls !== true && !holdsCallableName(binding.text)) {
    return {
      replacement: calledBoundText(
        binding.text,
        args.map((arg) => substituteName(arg, binding)),
      ),
      end,
    };
  }
  if (sameName(name, "LET") || sameName(name, "LAMBDA")) {
    return { replacement: `${text.slice(start, open + 1)}${nestedBindingArguments(name, args, binding).join(", ")})`, end };
  }
  return null;
}

const LAMBDA_WRITTEN = /(?<![A-Za-z0-9_.])LAMBDA\s*\(/gi;
const writesLambda = (text: string): boolean => matchesStartingNames(text, LAMBDA_WRITTEN).length > 0;

/** What a call of a name bound to `text` (not a function's name) is written as: the bracketed text called, which the
 *  evaluator reads (a reference called is #REF!, a value #VALUE!). When both the text and an argument hold a LAMBDA
 *  the call is deferred until it is evaluated: a LAMBDA handed itself (`g(g, n-1)`) would be inlined without end,
 *  and IF evaluates only the branch it takes. A LAMBDA loses its brackets there, or a recursion adds a pair a level. */
const calledBoundText = (text: string, argumentTexts: string[]): string =>
  writesLambda(text) && argumentTexts.some(writesLambda)
    ? `${DEFERRED_CALL}(${[text, ...argumentTexts].map((written) => loneLambda(written) ?? written).join(", ")})`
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
function writtenUse(identifier: string, isCall: boolean, after: string, binding: Binding): string {
  if (!sameName(identifier, binding.name) || after.startsWith("!")) return identifier;
  if ("lambda" in binding) return isCall ? identifier : `LAMBDA(${[...binding.lambda.params.map(writtenParameter), binding.lambda.body].join(", ")})`;
  if (!isCall) return binding.text;
  if (binding.keepsCalls === true) return identifier;
  return holdsCallableName(binding.text) ? (bareName(binding.text) ?? identifier) : identifier;
}

/** Where quoted text or an error literal (`#N/A`, whose letters are no name) starting at `index` ends, or null. */
function endOfVerbatim(text: string, index: number): number | null {
  const char = text[index];
  if (char === '"' || char === "'") return endOfQuoted(text, index);
  const errorLength = char === "#" ? errorLengthAt(text, index) : 0;
  return errorLength > 0 ? index + errorLength : null;
}

const NO_OFFSETS: ReadonlySet<number> = new Set();

/** `text` with `binding` written in. */
export function substituteName(text: string, binding: Binding): string {
  const pieces: string[] = [];
  const state = { index: 0 };
  const columns = binding.keepsLineRanges === true ? lineRangeOffsets(text) : NO_OFFSETS;
  while (state.index < text.length) {
    const before = characterBefore(text, state.index);
    const isName = !IDENTIFIER_BEFORE.test(before) && !columns.has(state.index);
    const identifier = isName ? IDENTIFIER.exec(text.slice(state.index))?.[0] : undefined;
    const verbatimEnd = endOfVerbatim(text, state.index);
    if (verbatimEnd !== null || identifier === undefined) {
      const end = verbatimEnd ?? state.index + 1;
      pieces.push(text.slice(state.index, end));
      state.index = end;
      continue;
    }
    const after = text.slice(state.index + identifier.length);
    const isCall = /^\s*\(/.test(after);
    const call = isCall ? rewrittenCall(text, state.index, identifier, binding) : null;
    if (call) {
      pieces.push(call.replacement);
      state.index = call.end;
      continue;
    }
    pieces.push(writtenUse(identifier, isCall, after, binding));
    state.index += identifier.length;
  }
  return pieces.join("");
}

/** `text` with each binding written in, the latest first, so a name bound twice takes its latest value. */
export const substituteNames = (text: string, bindings: readonly Binding[]): string =>
  bindings.toReversed().reduce((written, binding) => substituteName(written, binding), text);

/** Where the first `LAMBDA(…)` written outside quotes starts, from `from`, or -1. */
function nextLambda(text: string, from: number): number {
  return findOutsideQuotes(text, from, (index) => !IDENTIFIER_BEFORE.test(characterBefore(text, index)) && /^LAMBDA\s*\(/i.test(text.slice(index)));
}

const CALLED_BRACKET = new RegExp(String.raw`[${NAME_CHARACTERS}$!'")\]]\s*$`, "u");

/** Whether the bracket opening at `open` groups an expression, rather than holding a call's arguments. */
const isGroupingBracket = (text: string, open: number): boolean => !CALLED_BRACKET.test(text.slice(0, open));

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
 *  around a LAMBDA, and a LAMBDA a call answers, do not keep it from being called. */
export const inlineLambdaCalls = (text: string): string => inlinedFrom(overLimitLambdasRefused(unbracketCalledLambdas(text)), 0);

/** `text` with each LAMBDA written with more parameters than a LAMBDA takes written as #VALUE!, before anything reads
 *  it as a LAMBDA, a function value or a call: called, it is a value called, which is that value's error. */
function overLimitLambdasRefused(text: string): string {
  // A loop, not a recursion: a formula may write thousands of LAMBDAs side by side.
  const state = { text, from: 0 };
  for (;;) {
    const start = nextLambda(state.text, state.from);
    if (start === -1) return state.text;
    const open = state.text.indexOf("(", start);
    const close = endOfBracket(state.text, open);
    const exceeds = exceedsLambdaParameters(writtenLambda(state.text.slice(start, close))?.params.length ?? 0);
    state.text = exceeds ? state.text.slice(0, start) + REFUSED_LAMBDA + state.text.slice(close) : state.text;
    state.from = exceeds ? start + REFUSED_LAMBDA.length : open + 1;
  }
}

function inlinedFrom(text: string, from: number): string {
  const start = nextLambda(text, from);
  if (start === -1) return text;
  const open = text.indexOf("(", start);
  const close = endOfBracket(text, open);
  const written = text.slice(start, close);
  const lambda = parseLambda(written);
  if (text[close] !== "(" || writtenLambda(written) === null) return inlinedFrom(text, open + 1);
  const end = endOfBracket(text, close);
  const inlined = lambda ? (inlinedCall(lambda, splitArguments(text.slice(close + 1, end - 1))) ?? WRONG_ARGUMENT_COUNT) : INVALID_PARAMETER;
  return inlinedFrom(text.slice(0, start) + inlined + text.slice(end), start);
}
