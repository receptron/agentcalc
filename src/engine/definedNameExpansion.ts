/**
 * A formula's text with the defined names it uses written in, by the same binding LET and LAMBDA use (nameBinding.ts):
 * a reference, constant or formula as its bracketed text, a LAMBDA as a LAMBDA a call inlines. A name's definition is
 * written out through the names it uses in turn. A named LAMBDA that calls itself keeps that call as its name, written
 * out one level more each time the call is evaluated; any other name that reaches itself is circular, #REF!. Pure.
 */

import { isOther, isWhitespace, lastSolidIndex, nextSolidToken, type FormulaToken } from "./formulaTokens";
import { startsColumnRange } from "./sheetlessReferences";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { isOnExcelGrid } from "./excelGrid";
import { stripOuterParens } from "./outerParens";
import { quotedSheetName } from "./sheetNameQuoting";
import { parseLambda, substituteNames, type Binding } from "./nameBinding";
import { namesDrawOrLet } from "./drawingArgument";
import { CELL_FORM, EVALUATOR_FORM, type TextForm } from "./textForm";
import {
  hasNames,
  isLambdaBody,
  namesSeenBy,
  namesSeenFrom,
  nameTableOf,
  sheetScopedName,
  type DefinedName,
  type NamedSheet,
  type NameTable,
} from "./definedNames";

/** What expanding a formula on one sheet needs: the names it sees, and whether a name is a function's. */
export interface NameScope {
  table: NameTable;
  seen: ReadonlyMap<string, DefinedName>;
  isFunctionName: (name: string) => boolean;
}

// A name a definition's own scope does not hold, as an undefined name answers.
const UNDEFINED_NAME = "#NAME?";

// A name reaching itself other than as a named LAMBDA's call: as a cell on a circular reference does here.
const CIRCULAR_NAME = "#REF!";

const keyOf = (defined: DefinedName): string => `${defined.scope}|${defined.sheet.toUpperCase()}|${defined.name.toUpperCase()}`;

/** The sheet a `sheet` or word token before `!` names, its quotes taken off. */
const sheetOfToken = (token: FormulaToken): string => (token.kind === "sheet" ? token.text.slice(1, -1).replaceAll("''", "'") : token.text);

/** The other sheet's name `Sheet!Name` writes at the `!` at `index`, or undefined. */
function qualifiedNameAt(tokens: readonly FormulaToken[], index: number, table: NameTable): DefinedName | undefined {
  const sheet = tokens[index - 1];
  const name = tokens[index + 1];
  if (!isOther(tokens[index], "!") || sheet === undefined || name?.kind !== "word" || startsColumnRange(tokens, index + 1)) return undefined;
  return sheet.kind === "sheet" || sheet.kind === "word" ? sheetScopedName(table, sheetOfToken(sheet), name.text) : undefined;
}

/** The names `text` may use: each word that is a name `seen` holds, and each `Sheet!Name`. */
function usedNames(tokens: readonly FormulaToken[], seen: ReadonlyMap<string, DefinedName>, table: NameTable): DefinedName[] {
  const words = tokens.flatMap((token) => (token.kind === "word" ? [seen.get(token.text.toUpperCase())] : []));
  const qualified = tokens.map((_, index) => qualifiedNameAt(tokens, index, table));
  return [...new Set([...words, ...qualified].filter((defined): defined is DefinedName => defined !== undefined))];
}

/** One expansion's state: the names being written out, innermost last, those of them the text reached again, and the
 *  rule its quoted text is read by. */
interface Expansion {
  scope: NameScope;
  stack: DefinedName[];
  reached: Set<string>;
  form: TextForm;
  /** Whether a scope around binds LET or a drawing function's name (drawingArgument.ts). */
  drawsAsWritten?: boolean;
}

/** Whether `defined` is being written out already, noted as reached when it is. */
function isOpen(defined: DefinedName, expansion: Expansion): boolean {
  const open = expansion.stack.some((outer) => keyOf(outer) === keyOf(defined));
  if (open) expansion.reached.add(keyOf(defined));
  return open;
}

/** `text` with each `Sheet!Name` written as the bracketed definition of that sheet's name, one being written out left as it is. */
function withQualifiedNamesWritten(tokens: readonly FormulaToken[], expansion: Expansion): string {
  const pieces: string[] = [];
  const at = { index: 0 };
  while (at.index < tokens.length) {
    const defined = qualifiedNameAt(tokens, at.index + 1, expansion.scope.table);
    if (defined === undefined || isOpen(defined, expansion)) {
      pieces.push(tokens[at.index]?.text ?? "");
      at.index += 1;
      continue;
    }
    pieces.push(`(${expandedDefinition(defined, expansion)})`);
    at.index += 3;
  }
  return pieces.join("");
}

/** A name's definition written out through the names it sees. A name it reaches that is still being written out is
 *  left as itself: the definition is then on a cycle, kept only by a LAMBDA, whose call is evaluated when it is met. */
function expandedDefinition(defined: DefinedName, expansion: Expansion): string {
  const key = keyOf(defined);
  const scope = { ...expansion.scope, seen: namesSeenBy(expansion.scope.table, defined) };
  const reached = new Set<string>();
  const body = expansion.form.fromCell(defined.body);
  const text = expandedText(body, { scope, stack: [...expansion.stack, defined], reached, form: expansion.form, drawsAsWritten: expansion.drawsAsWritten });
  const onCycle = reached.size > 0;
  reached.delete(key);
  reached.forEach((outer) => expansion.reached.add(outer));
  return onCycle && !isLambdaBody(defined.body) ? CIRCULAR_NAME : text;
}

/** The binding `defined` stands for: its LAMBDA, or its bracketed text. */
function bindingOf(defined: DefinedName, expansion: Expansion): Binding {
  const text = expandedDefinition(defined, expansion);
  const lambda = isLambdaBody(text) ? parseLambda(text, expansion.form) : null;
  if (lambda !== null) return { name: defined.name, lambda, keepsLineRanges: true };
  const keepsCalls = expansion.scope.isFunctionName(defined.name);
  return { name: defined.name, text: `(${text})`, keepsCalls, standsForReference: isGridReference(stripOuterParens(text).trim()), keepsLineRanges: true };
}

/** Whether `text` is nothing but a reference on the sheet's grid: a range, or a cell whose column fits (`ATAN2`, a
 *  function's name, is no cell). */
const isGridReference = (text: string): boolean =>
  isSoleReference(text) && (isSoleRangeReference(text) || isOnExcelGrid(text.slice(text.lastIndexOf("!") + 1)));

/** In a definition, each spelling another scope defines that the definition's own does not: undefined there, #NAME?,
 *  rather than left for the formula's sheet to read as its own name when the text is evaluated. */
function hiddenBindings(tokens: readonly FormulaToken[], expansion: Expansion): Binding[] {
  if (expansion.stack.length === 0) return [];
  const { table, seen } = expansion.scope;
  const spellings = new Set([...table.workbook.keys(), ...[...table.sheets.values()].flatMap((own) => Array.from(own.keys()))]);
  const words = new Set(tokens.flatMap((token) => (token.kind === "word" ? [token.text.toUpperCase()] : [])));
  return [...words]
    .filter((word) => spellings.has(word) && !seen.has(word))
    .map((name) => ({ name, text: UNDEFINED_NAME, keepsCalls: expansion.scope.isFunctionName(name), keepsLineRanges: true }));
}

/** `text` with each call of a sheet's own LAMBDA being written out (its call of itself) written `Sheet!Name(…)`, so
 *  the call, evaluated later on whichever sheet uses it, reads that sheet's name. Spaces before its `(` are dropped,
 *  as a qualified call is read only with its bracket next to the name. */
function withOwnCallsQualified(text: string, expansion: Expansion): string {
  const tokens = expansion.form.tokens(text);
  const ownOpen = (token: FormulaToken | undefined): DefinedName | undefined => {
    const defined = token?.kind === "word" ? expansion.scope.seen.get(token.text.toUpperCase()) : undefined;
    return defined?.scope === "sheet" && expansion.stack.includes(defined) ? defined : undefined;
  };
  const qualified = new Set(
    tokens.flatMap((token, index) =>
      ownOpen(token) !== undefined && isOther(nextSolidToken(tokens, index), "(") && !isOther(tokens[index - 1], "!") ? [index] : [],
    ),
  );
  return tokens
    .map((token, index) => {
      const defined = qualified.has(index) ? ownOpen(token) : undefined;
      if (defined !== undefined) return `${quotedSheetName(defined.sheet)}!${token.text}`;
      return isWhitespace(token) && qualified.has(lastSolidIndex(tokens, index)) ? "" : token.text;
    })
    .join("");
}

/** `text` with the names `expansion` sees written in, a name already being written out left as itself. */
function expandedText(text: string, expansion: Expansion): string {
  const tokens = expansion.form.tokens(text);
  const used = usedNames(tokens, expansion.scope.seen, expansion.scope.table);
  const hidden = hiddenBindings(tokens, expansion);
  if (used.length === 0 && hidden.length === 0) return text;
  const bound = [...expansion.scope.seen.values()].filter((defined) => used.includes(defined));
  // A formula binding the name LET or a drawing function's, around this text too, would rebind the LET a call binding
  // its draws is written as.
  const drawsAsWritten = expansion.drawsAsWritten === true || namesDrawOrLet(text, expansion.form.quotes);
  const inner = { ...expansion, drawsAsWritten };
  const written = bound
    .filter((defined) => !isOpen(defined, inner))
    .map((defined) => bindingOf(defined, inner))
    .map((binding) => ("lambda" in binding ? { ...binding, drawsAsWritten } : binding));
  return substituteNames(withOwnCallsQualified(withQualifiedNamesWritten(tokens, inner), inner), [...hidden, ...written], expansion.form);
}

/** `text`, a formula's body on the sheet `scope` is for, with the defined names it uses written in. `form` is the form
 *  `text` is in, a cell's formula as written or the evaluator's (the default); each definition is put in it first. */
export const withDefinedNames = (text: string, scope: NameScope, form: TextForm = EVALUATOR_FORM): string =>
  expandedText(text, { scope, stack: [], reached: new Set(), form });

/** Whether `defined` reaches itself other than as a named LAMBDA calling itself: a circular name. Told from the names its
 *  expansion reached, not from its text, since a definition may be `#REF!` itself. */
export function isCircularName(defined: DefinedName, scope: NameScope): boolean {
  if (isLambdaBody(defined.body)) return false;
  const reached = new Set<string>();
  expandedText(defined.body, { scope: { ...scope, seen: namesSeenBy(scope.table, defined) }, stack: [defined], reached, form: CELL_FORM });
  return reached.has(keyOf(defined));
}

/** What a formula on `sheetName` expands its names with, or null when the workbook defines none. */
export function nameScopeFor(
  sheets: readonly NamedSheet[],
  sheetName: string,
  functions: { isBuiltIn: (name: string) => boolean; isFunctionName: (name: string) => boolean },
): NameScope | null {
  if (!sheets.some((sheet) => Array.isArray(sheet.names) && sheet.names.length > 0)) return null;
  const table = nameTableOf(sheets, functions.isBuiltIn);
  return hasNames(table) ? { table, seen: namesSeenFrom(table, sheetName), isFunctionName: functions.isFunctionName } : null;
}
