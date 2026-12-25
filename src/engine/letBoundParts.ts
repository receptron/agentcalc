// The parts of a text written as one LET call, each name it binds written as a number where it stands for a value.

import { isValidName } from "./boundNames";
import { writtenNames } from "./calledText";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { closingBrackets } from "./referenceCalls";
import { functionRegistry } from "./registry";

const LET_NAME = "LET";
// A number standing where a bound name is written: a value, never a reference, a call or a name.
const VALUE_DIGIT = "0";
const LOGICALS: ReadonlySet<string> = new Set(["TRUE", "FALSE"]);
// The only tokens a split part may write: spaces, a string literal, a number, an ASCII name, an operator or bracket.
// Anything else (`:`, `#`, `!`, `$`, `%`, an error literal, a non-ASCII letter) leaves the text unsplit.
const TOKEN = /\s+|"[^"]*"|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_.]*|[-+*/^&=<>,;(){}]/g;
const NAME_TOKEN = /^[A-Za-z_]/;
const ASCII_NAME = /^[A-Za-z_][A-Za-z0-9_.]*$/;
// A number or string literal run straight into a name or number (`1A1`, `""LAMBDA(`) refuses the split.
const VALUE_TOKEN = /^[\d."]/;
const NAME_OR_NUMBER = /^[\w.]/;
const SPACE_TOKEN = /^\s/;
const OPEN = "(";

interface Token {
  text: string;
  start: number;
}

/** The arguments of `text` when it is one LET call and nothing else (`LET(x,RAND(),x)`), else null. */
function letArguments(text: string): string[] | null {
  const trimmed = text.trim();
  const [first] = writtenNames(trimmed);
  if (first?.start !== 0 || first.name.toUpperCase() !== LET_NAME || first.callOpen !== first.end) return null;
  const close = closingBrackets(blankedLiterals(trimmed))[first.callOpen] ?? -1;
  if (close !== trimmed.length - 1) return null;
  const args = parseFunctionArgs(trimmed.slice(first.callOpen + 1, close));
  // Past the count LET takes the evaluator refuses the call, so its parts are never split.
  const takes = functionRegistry.get(LET_NAME)?.maxArgs ?? 0;
  return args.length >= 3 && args.length <= takes && args.length % 2 === 1 ? args : null;
}

/** The tokens of `text`, its literals blanked, or null when it writes anything `TOKEN` does not read, or a number run
 *  or string into a name or number after it (`1A1`, `1.A2`, `""LAMBDA(`), which the evaluator may read otherwise. */
function tokensOf(text: string): Token[] | null {
  const tokens = [...blankedLiterals(text).matchAll(TOKEN)].map((match) => ({ text: match[0], start: match.index }));
  const endOf = (at: number): number => (tokens[at]?.start ?? 0) + (tokens[at]?.text.length ?? 0);
  const contiguous = tokens.every((token, at) => token.start === endOf(at - 1)) && endOf(tokens.length - 1) === text.length;
  const runOn = tokens.some((token, at) => VALUE_TOKEN.test(token.text) && NAME_OR_NUMBER.test(tokens[at + 1]?.text ?? ""));
  return contiguous && !runOn ? tokens : null;
}

/** How the name token at `at` is written: called (a bracket right after it), spaced from a bracket, or bare. */
function nameCall(tokens: readonly Token[], at: number): "called" | "spaced" | "bare" {
  const after = tokens[at + 1];
  const next = after !== undefined && SPACE_TOKEN.test(after.text) ? tokens[at + 2] : after;
  if (next?.text !== OPEN) return "bare";
  return tokens[at + 1]?.text === OPEN ? "called" : "spaced";
}

/** Whether the name token at `at` is one a part may write: a name bound before it written bare, a built-in function
 *  other than LET called, or a logical. A name bound later, a reference, a workbook function or a callback is not. */
function permittedName(tokens: readonly Token[], at: number, bound: readonly string[], binding: readonly string[]): boolean {
  const name = (tokens[at]?.text ?? "").toUpperCase();
  const call = nameCall(tokens, at);
  if (binding.includes(name)) return call === "bare" && bound.includes(name);
  if (call === "called") return name !== LET_NAME && functionRegistry.isBuiltIn(name);
  return call === "bare" && LOGICALS.has(name);
}

/** `part` with each name of `bound` written as a number of its width, or null unless every token in it is one
 *  `tokensOf` reads and every name one `permittedName` permits. */
function boundAsValues(part: string, bound: readonly string[], binding: readonly string[]): string | null {
  const tokens = tokensOf(part);
  if (tokens === null) return null;
  const names = tokens.flatMap((token, at) => (NAME_TOKEN.test(token.text) ? [at] : []));
  if (!names.every((at) => permittedName(tokens, at, bound, binding))) return null;
  const isLocal = (token: Token): boolean => NAME_TOKEN.test(token.text) && binding.includes(token.text.toUpperCase());
  const written = (token: Token): string => part.slice(token.start, token.start + token.text.length);
  return tokens.map((token) => (isLocal(token) ? VALUE_DIGIT.repeat(token.text.length) : written(token))).join("");
}

/** When `text` is one LET call whose names are distinct valid names, its value parts and its calculation, in written
 *  order, each with the names bound before it written as numbers; else null. A part written empty is turned away. */
export function letBoundParts(text: string): string[] | null {
  const args = letArguments(text);
  if (args === null) return null;
  const written = args.filter((_, index) => index % 2 === 0 && index < args.length - 1).map((name) => name.trim());
  // A name is read as the token scan reads one, so an uppercase spelt otherwise (`ß` as `SS`) never matches a use.
  if (!written.every((name) => ASCII_NAME.test(name))) return null;
  const names = written.map((name) => name.toUpperCase());
  if (!names.every(isValidName) || new Set(names).size !== names.length) return null;
  const parts = args.filter((_, index) => index % 2 === 1 || index === args.length - 1);
  if (parts.some((part) => part.trim() === "")) return null;
  const substituted = parts.map((part, index) => boundAsValues(part, names.slice(0, index), names));
  return substituted.every((part): part is string => part !== null) ? substituted : null;
}
