/**
 * Where a reference across sheets (`Jan:Mar!A1`) ends up, followed outward from where it is written. Excel keeps it a
 * reference only where a built-in's argument takes one (parameterClasses.ts); read as a value or an array (an
 * operator's operand, the formula's own value, an argument taking a value) it is #REF!. Kept a reference, a function
 * Microsoft lists for 3-D references reads it; IF's and CHOOSE's chosen arguments, a LET binding and a LAMBDA
 * argument pass it on, to where the call stands or to every use of the name; anything else answers #VALUE!, as does
 * a span passed on that is read as a value. In brackets that are no call's own it is no reference (#NAME?), unless it
 * or the brackets holding it alone are an intersection operand, which stays a reference. Pure.
 */

import { isOther, isWhitespace, type FormulaToken } from "./formulaTokens";
import { keepsReference } from "./parameterClasses";
import type { Extent } from "./rangeOperands";

/** What a span ends as: read by a listed function, read as a value, passed as a reference to no reader, or bracketed. */
export type SpanEnd = "read" | "value" | "reference" | "brackets";

// Microsoft's "Create a reference to the same cell range on multiple worksheets", with the older names of the
// listed STDEV.S, STDEV.P, VAR.S and VAR.P.
const SPAN_READERS = new Set([
  "SUM",
  "AVERAGE",
  "AVERAGEA",
  "COUNT",
  "COUNTA",
  "HARMEAN",
  "KURT",
  "LARGE",
  "MAX",
  "MAXA",
  "MEDIAN",
  "MIN",
  "MINA",
  "PERCENTILE",
  "PERCENTILE.EXC",
  "PERCENTILE.INC",
  "PERCENTRANK",
  "PERCENTRANK.EXC",
  "PERCENTRANK.INC",
  "QUARTILE",
  "QUARTILE.EXC",
  "QUARTILE.INC",
  "PRODUCT",
  "RANK",
  "RANK.EQ",
  "RANK.AVG",
  "SKEW",
  "SMALL",
  "STDEV.S",
  "STDEV.P",
  "STDEVA",
  "STDEVPA",
  "TRIMMEAN",
  "VAR.S",
  "VAR.P",
  "VARA",
  "VARPA",
  "STDEV",
  "STDEVP",
  "VAR",
  "VARP",
]);

// The functions answering the argument they choose as written, a reference kept (IF's and CHOOSE's `S` arguments).
const PASSING = new Set(["IF", "CHOOSE"]);

interface Walk {
  readonly tokens: readonly FormulaToken[];
  readonly oneCell: boolean;
}

/** The index of the bracket left open before `index`, or -1 at the top level. */
function enclosingOpen(tokens: readonly FormulaToken[], index: number): number {
  const depth = { level: 0 };
  return tokens.slice(0, index).findLastIndex((token) => {
    if (isOther(token, ")")) depth.level += 1;
    if (!isOther(token, "(")) return false;
    if (depth.level === 0) return true;
    depth.level -= 1;
    return false;
  });
}

/** The index of the `)` closing the bracket at `open`, or the last token when none does. */
function matchingClose(tokens: readonly FormulaToken[], open: number): number {
  const depth = { level: 0 };
  const offset = tokens.slice(open).findIndex((token) => {
    if (isOther(token, "(")) depth.level += 1;
    if (isOther(token, ")")) depth.level -= 1;
    return depth.level === 0;
  });
  return offset === -1 ? tokens.length - 1 : open + offset;
}

/** The first token from `at` on, by `step`, that is no space, or undefined. */
function solidFrom(tokens: readonly FormulaToken[], at: number, step: 1 | -1): FormulaToken | undefined {
  const indices = Array.from({ length: step === 1 ? tokens.length - at : at + 1 }, (_, offset) => at + offset * step);
  const found = indices.find((index) => !isWhitespace(tokens[index] ?? { text: "" }));
  return found === undefined ? undefined : tokens[found];
}

const isNesting = (token: FormulaToken, opens: boolean): boolean => isOther(token, opens ? "(" : ")") || isOther(token, opens ? "{" : "}");

/** The arguments of the bracket at `open`, split at its own commas. */
function argumentsOf(tokens: readonly FormulaToken[], open: number): Extent[] {
  const close = matchingClose(tokens, open);
  const depth = { level: 0 };
  const commas = tokens.slice(open + 1, close).flatMap((token, offset) => {
    if (isNesting(token, true)) depth.level += 1;
    if (isNesting(token, false)) depth.level -= 1;
    return depth.level === 0 && isOther(token, ",") ? [open + 1 + offset] : [];
  });
  const bounds = [open, ...commas, close];
  return bounds.slice(1).map((bound, at) => ({ first: (bounds[at] ?? open) + 1, last: bound - 1 }));
}

const holding = (args: readonly Extent[], at: number): number => args.findIndex(({ first, last }) => first <= at && at <= last);

/** The name an argument is, written alone, upper-cased; undefined for anything else. */
function nameIn(tokens: readonly FormulaToken[], { first, last }: Extent): string | undefined {
  const solid = tokens.slice(first, last + 1).filter((token) => !isWhitespace(token));
  const [only] = solid;
  return solid.length === 1 && only?.kind === "word" ? only.text.toUpperCase() : undefined;
}

/** The call's name upper-cased, when the bracket at `open` is a word's argument list. */
const callName = (tokens: readonly FormulaToken[], open: number): string | undefined => {
  const call = tokens[open - 1];
  return call?.kind === "word" ? call.text.toUpperCase() : undefined;
};

/** The arguments of the call at `open` in which it binds names, and the arguments those names reach. */
function bindings(tokens: readonly FormulaToken[], open: number): { names: Extent[]; scope: Extent[] } {
  const name = callName(tokens, open);
  const args = argumentsOf(tokens, open);
  if (name === "LAMBDA") return { names: args.slice(0, -1), scope: args.slice(-1) };
  if (name === "LET") return { names: args.slice(0, -1).filter((_, at) => at % 2 === 0), scope: args.slice(1) };
  return { names: [], scope: [] };
}

/** Whether the call at `open` binds `name` where the token at `at` reads it, or `at` is where it binds a name. */
function bindsAt(tokens: readonly FormulaToken[], open: number, name: string, at: number): boolean {
  const { names, scope } = bindings(tokens, open);
  if (holding(names, at) !== -1) return true;
  return names.some((written) => written.last < at && nameIn(tokens, written) === name) && holding(scope, at) !== -1;
}

/** Whether a LET or LAMBDA inside `binder` (or anywhere, for -1) binds `name` for the token at `at`. */
function boundBetween(tokens: readonly FormulaToken[], at: number, name: string, binder: number): boolean {
  const open = enclosingOpen(tokens, at);
  if (open <= binder) return false;
  return bindsAt(tokens, open, name, at) || boundBetween(tokens, open, name, binder);
}

/** The tokens in `scope` reading the name `name` bound by the call at `binder`. */
function usesOf(tokens: readonly FormulaToken[], name: string, scope: Extent, binder: number): number[] {
  return Array.from({ length: scope.last - scope.first + 1 }, (_, offset) => scope.first + offset).filter((at) => {
    const token = tokens[at];
    return (
      token?.kind === "word" && token.text.toUpperCase() === name && !isOther(solidFrom(tokens, at + 1, 1), "(") && !boundBetween(tokens, at, name, binder)
    );
  });
}

/** Read when every use of a name holding the span reads it; otherwise passed to no reader. */
function usesEnd(walk: Walk, uses: readonly number[]): SpanEnd {
  const read = uses.length > 0 && uses.every((at) => reachOf(walk, { first: at, last: at }, true) === "read");
  return read ? "read" : "reference";
}

/** A span bound by the LET at `open` as its argument `index`: what its uses make of it, or the call's own end. */
function letEnd(walk: Walk, open: number, args: readonly Extent[], index: number): SpanEnd {
  if (index === args.length - 1) return reachOf(walk, { first: open - 1, last: matchingClose(walk.tokens, open) }, true);
  const name = index % 2 === 1 ? nameIn(walk.tokens, args[index - 1] ?? { first: 0, last: -1 }) : undefined;
  if (name === undefined) return "reference";
  const scope = { first: args[index + 1]?.first ?? 0, last: matchingClose(walk.tokens, open) - 1 };
  return usesEnd(walk, usesOf(walk.tokens, name, scope, open));
}

/** A span the body of the LAMBDA at `open` answers: the end of the call invoking it there, if any. */
function lambdaBodyEnd(walk: Walk, open: number, args: readonly Extent[], index: number): SpanEnd {
  const close = matchingClose(walk.tokens, open);
  if (index !== args.length - 1 || !isOther(walk.tokens[close + 1], "(")) return "reference";
  return reachOf(walk, { first: open - 1, last: matchingClose(walk.tokens, close + 1) }, true);
}

/** A span given as argument `index` of the call `LAMBDA(...)(...)` whose arguments open at `open`. */
function invokedEnd(walk: Walk, open: number, index: number): SpanEnd {
  const lambdaOpen = enclosingOpen(walk.tokens, open - 1);
  if (lambdaOpen === -1 || callName(walk.tokens, lambdaOpen) !== "LAMBDA") return "reference";
  const parameters = argumentsOf(walk.tokens, lambdaOpen);
  const body = parameters.at(-1);
  const name = index < parameters.length - 1 ? nameIn(walk.tokens, parameters[index] ?? { first: 0, last: -1 }) : undefined;
  return name === undefined || body === undefined ? "reference" : usesEnd(walk, usesOf(walk.tokens, name, body, lambdaOpen));
}

/** A span standing whole as an argument of the call whose bracket opens at `open`. */
function argumentEnd(walk: Walk, open: number, node: Extent, passed: boolean): SpanEnd {
  const args = argumentsOf(walk.tokens, open);
  const index = holding(args, node.first);
  if (isOther(walk.tokens[open - 1], ")")) return invokedEnd(walk, open, index);
  const name = callName(walk.tokens, open) ?? "";
  if (name === "LET") return letEnd(walk, open, args, index);
  if (name === "LAMBDA") return lambdaBodyEnd(walk, open, args, index);
  if (boundBetween(walk.tokens, open - 1, name, -1)) return "reference";
  if (PASSING.has(name) && index >= 1) return reachOf(walk, { first: open - 1, last: matchingClose(walk.tokens, open) }, true);
  if (keepsReference(name, index, walk.oneCell)) return SPAN_READERS.has(name) ? "read" : "reference";
  return passed ? "reference" : "value";
}

/** Whether the solid tokens beside an operand are another operand, so the space between is the intersection operator,
 *  whose operands stay references. */
const intersects = (before: FormulaToken | undefined, after: FormulaToken | undefined): boolean =>
  (before !== undefined && (before.kind !== "other" || isOther(before, ")"))) || (after !== undefined && (after.kind !== "other" || isOther(after, "(")));

const isCallBracket = (tokens: readonly FormulaToken[], open: number): boolean => tokens[open - 1]?.kind === "word" || isOther(tokens[open - 1], ")");

/** The index of the first token from `at`, stepping by `step`, that is no space; past either end when none is. */
function solidAt(tokens: readonly FormulaToken[], at: number, step: 1 | -1): number {
  let index = at;
  while (index >= 0 && index < tokens.length && isWhitespace(tokens[index] ?? { text: "" })) index += step;
  return index;
}

/** `node` widened through each bracket that is no call's own and holds it alone, one pair per step: the brackets
 *  beside a balanced extent with only spaces between are a matched pair. */
function groupedExtent(tokens: readonly FormulaToken[], node: Extent): Extent {
  const extent = { ...node };
  for (;;) {
    const [open, close] = [solidAt(tokens, extent.first - 1, -1), solidAt(tokens, extent.last + 1, 1)];
    if (!isOther(tokens[open], "(") || !isOther(tokens[close], ")") || isCallBracket(tokens, open)) return extent;
    Object.assign(extent, { first: open, last: close });
  }
}

/** A span in brackets that are no call's own: a reference where it, or the brackets holding it alone, is an intersection
 *  operand and no range end, as the same span written without them is; otherwise no reference. */
function bracketedEnd(tokens: readonly FormulaToken[], node: Extent): SpanEnd {
  const extent = groupedExtent(tokens, node);
  const [before, after] = [tokens[solidAt(tokens, extent.first - 1, -1)], tokens[solidAt(tokens, extent.last + 1, 1)]];
  if (isOther(before, ":") || isOther(after, ":")) return "brackets";
  return intersects(before, after) ? "reference" : "brackets";
}

/** Where the expression at `node` ends; `passed` once a span has been kept a reference on its way out. */
function reachOf(walk: Walk, node: Extent, passed: boolean): SpanEnd {
  const { tokens } = walk;
  const open = enclosingOpen(tokens, node.first);
  const [before, after] = [solidFrom(tokens, node.first - 1, -1), solidFrom(tokens, node.last + 1, 1)];
  const isCall = open !== -1 && isCallBracket(tokens, open);
  if (open !== -1 && !isCall) {
    if (!passed) return bracketedEnd(tokens, node);
    const alone = isOther(before, "(") && isOther(after, ")");
    return alone ? reachOf(walk, { first: open, last: matchingClose(tokens, open) }, true) : "reference";
  }
  const whole =
    open === -1 ? before === undefined && after === undefined : (isOther(before, "(") || isOther(before, ",")) && (isOther(after, ",") || isOther(after, ")"));
  if (!whole && intersects(before, after)) return "reference";
  if (!whole || open === -1) return passed ? "reference" : "value";
  return argumentEnd(walk, open, node, passed);
}

/** What the span written at `span` among `tokens` ends as; `oneCell` says its area is one cell. */
export const spanEnd = (tokens: readonly FormulaToken[], span: Extent, oneCell: boolean): SpanEnd => reachOf({ tokens, oneCell }, span, false);
