/**
 * Whether a LAMBDA's body is a calculation of value operators alone over literals and its own parameters (`rc*2`,
 * `-rc`, `rc&"x"`, `1+2`), so that, its call written in, it answers a value and holds no reference, union, sheet, array,
 * error literal, call, draw or other name. Permitted, and nothing else:
 * - each piece is a number, a double-quoted text, TRUE or FALSE, one of the parameters, a value operator, a bracket or
 *   a space; no backslash, so the text form cannot matter;
 * - the pieces read as one well-formed calculation, two operands never side by side (a space between them intersects);
 * - a body naming a parameter has a value operator outside its brackets other than a sign `+`, so the argument written
 *   for it is never the answer itself.
 * Pure.
 */

import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { matchedForm } from "./boundNames";
import { stripOuterParens } from "./outerParens";

// One letter per piece: an operand, a sign or binary `+` / `-`, another binary operator, a percent, a bracket.
const OPERAND = "o";
const BINARY = "b";
const SIGNS = new Set(["+", "-"]);
const BINARY_OPERATORS = new Set(["*", "/", "^", "&", "=", "<", ">", "<=", ">=", "<>"]);
const KEPT = new Set(["%", "(", ")"]);
const COMPARISON_PAIRS = new Set(["<=", ">=", "<>"]);
const TEXT_LITERAL = /^"(?:[^"]|"")*"$/;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
// One calculation without brackets: signs, an operand and percents, then operators joining more of the same.
const FLAT = String.raw`[+-]*o%*(?:[-+b][+-]*o%*)*`;
const BRACKETED_FLAT = new RegExp(String.raw`\(${FLAT}\)`, "g");
const WHOLE_FLAT = new RegExp(`^${FLAT}$`);
// A calculation that answers its one operand as written, a sign `+` at most before it.
const OPERAND_ITSELF = /^\+*o$/;

/** The letter for one solid piece, or null for a piece no such body holds. */
function pieceLetter(token: FormulaToken, parameters: ReadonlySet<string>): string | null {
  if (token.kind === "number") return OPERAND;
  if (token.kind === "text") return TEXT_LITERAL.test(token.text) ? OPERAND : null;
  if (token.kind === "word") return LOGICAL.test(token.text) || parameters.has(matchedForm(token.text)) ? OPERAND : null;
  if (token.kind !== "other") return null;
  if (SIGNS.has(token.text) || KEPT.has(token.text)) return token.text;
  return BINARY_OPERATORS.has(token.text) ? BINARY : null;
}

/** `tokens` with each comparison written as two characters (`<=`) joined into one piece. */
function joinedComparisons(tokens: readonly FormulaToken[]): FormulaToken[] {
  return tokens.reduce<FormulaToken[]>((joined, token) => {
    const last = joined.at(-1);
    const pair = last?.kind === "other" && token.kind === "other" ? last.text + token.text : "";
    if (COMPARISON_PAIRS.has(pair)) return [...joined.slice(0, -1), { kind: "other", text: pair }];
    return [...joined, token];
  }, []);
}

/** The body's pieces as letters, spaces left out, or null when one is not permitted. */
function bodyLetters(body: string, parameters: ReadonlySet<string>): string | null {
  const solid = joinedComparisons(formulaTokens(body)).filter((token) => token.text.trim() !== "");
  const letters = solid.map((token) => pieceLetter(token, parameters));
  return letters.every((letter) => letter !== null) ? letters.join("") : null;
}

/** `letters` with every bracketed calculation read as one operand, innermost first. */
function bracketsRead(letters: string): string {
  const state = { letters, previous: "" };
  while (state.letters !== state.previous) Object.assign(state, { previous: state.letters, letters: state.letters.replace(BRACKETED_FLAT, OPERAND) });
  return state.letters;
}

/** Whether `body` is a calculation of value operators alone over literals and `parameters` (names as written). */
export function isOperatorBody(body: string, parameters: readonly string[]): boolean {
  if (body.includes("\\")) return false;
  const known = new Set(parameters.map(matchedForm));
  const letters = bodyLetters(stripOuterParens(body), known);
  if (letters === null || letters === "") return false;
  const top = bracketsRead(letters);
  if (!WHOLE_FLAT.test(top)) return false;
  const namesParameter = formulaTokens(body).some((token) => token.kind === "word" && known.has(matchedForm(token.text)));
  return !namesParameter || !OPERAND_ITSELF.test(top);
}
