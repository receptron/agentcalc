/**
 * A workbook's defined names (Excel's Name Manager) as its sheets store them, the rules a name must meet, and the
 * names a formula on one sheet sees. Pure: whether a name is a built-in function is injected.
 */

import { isCellReferenceName, isEngineName, isLogicalName } from "./boundNames";
import { WORD_CHARACTERS } from "./nameCharacters";
import { withSheetOnReferences } from "./sheetlessReferences";
import { isCodeText } from "./codeText";
import { parseNumericString } from "./numericCoercion";

/** One name a sheet stores: `{ name: "TaxRate", refersTo: "=Inputs!$B$1" }`. */
export interface DefinedNameSpec {
  name: string;
  refersTo: string;
  /** "workbook" (the default): every sheet's formulas see it; "sheet": only the formulas of the sheet holding it. */
  scope?: "workbook" | "sheet";
  comment?: string;
}

/** A name that cannot be used, and why. */
interface DefinedNameProblem {
  name: string;
  sheet: string;
  reason: string;
}

/** A name ready to be written into formulas: its definition without the `=`, its references on a sheet. */
export interface DefinedName {
  name: string;
  body: string;
  sheet: string;
  scope: "workbook" | "sheet";
  comment?: string;
}

/** Every usable name of a workbook, keyed by upper-case spelling, and the ones that cannot be used. */
export interface NameTable {
  workbook: ReadonlyMap<string, DefinedName>;
  /** Each sheet's own names, keyed by its upper-case name. */
  sheets: ReadonlyMap<string, ReadonlyMap<string, DefinedName>>;
  problems: DefinedNameProblem[];
}

/** What a sheet holds that this file reads. */
export interface NamedSheet {
  name: string;
  names?: unknown;
}

// Excel's limit on a name's length.
export const MAX_NAME_CHARACTERS = 255;
// Excel lets a name start with `\`; this engine reads a name starting with a letter or `_`, so it refuses one.
const NAME_SPELLING = new RegExp(`^[\\p{L}_][${WORD_CHARACTERS}.]*$`, "u");
// R and C alone are refused as names, though a LET binds them: Excel reads them as the current row and column.
const ROW_OR_COLUMN = /^[RC]$/i;
const LOGICAL_TEXT = /^(?:TRUE|FALSE)$/i;
const LAMBDA_TEXT = /^\s*LAMBDA\s*\(/i;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const isDefinedNameSpec = (entry: unknown): entry is DefinedNameSpec =>
  isRecord(entry) &&
  typeof entry["name"] === "string" &&
  typeof entry["refersTo"] === "string" &&
  (entry["scope"] === undefined || entry["scope"] === "workbook" || entry["scope"] === "sheet");

/** The specs a sheet's `names` holds, skipping anything not shaped like one. */
export const nameSpecsOf = (names: unknown): DefinedNameSpec[] => (Array.isArray(names) ? names.filter(isDefinedNameSpec) : []);

/** Why `name` is not a valid defined name, or null when it is. */
export function nameSpellingProblem(name: string): string | null {
  if (Array.from(name).length > MAX_NAME_CHARACTERS) return `a name is at most ${MAX_NAME_CHARACTERS} characters`;
  if (!NAME_SPELLING.test(name)) return "a name starts with a letter or _, then letters, digits, . and _, with no spaces";
  if (isCellReferenceName(name) || ROW_OR_COLUMN.test(name)) return "a name cannot read as a cell reference (A1, R1C1) or be R or C";
  if (isLogicalName(name)) return "a name cannot be TRUE or FALSE";
  if (isEngineName(name)) return `${name.toUpperCase()} is reserved`;
  return null;
}

/** Whether a definition is written as a formula (`=…`), whose references a structural edit rewrites; else it is a constant. */
export const isFormulaDefinition = (refersTo: string): boolean => refersTo.trimStart().startsWith("=");

/** A definition as a formula's body: `=Inputs!$B$1` is `Inputs!$B$1`; text without `=` is a constant, a number or text. */
export function definitionBody(refersTo: string): string {
  const trimmed = refersTo.trim();
  if (trimmed.startsWith("=")) return trimmed.slice(1).trim();
  if (LOGICAL_TEXT.test(trimmed)) return trimmed;
  return writtenNumber(trimmed) ?? `"${trimmed.replaceAll('"', '""')}"`;
}

/** A constant written as a number (`1,200`, `25%`), read as a cell reads it, as a formula's number; null for text or a code (`007`). */
function writtenNumber(text: string): string | null {
  const value = isCodeText(text) ? null : parseNumericString(text);
  return value === null ? null : String(value);
}

/** Whether a definition's body is a LAMBDA, which a call of the name calls. */
export const isLambdaBody = (body: string): boolean => LAMBDA_TEXT.test(body);

/** Why `spec` cannot be used, or null. `isBuiltIn` says whether a name is one of the engine's functions. */
function specProblem(spec: DefinedNameSpec, isBuiltIn: (name: string) => boolean): string | null {
  const spelling = nameSpellingProblem(spec.name);
  if (spelling !== null) return spelling;
  const body = definitionBody(spec.refersTo);
  if (body === "") return "refersTo is empty";
  // A call of a name spelled as a function calls the function, so a LAMBDA bound to it could never be called.
  if (isLambdaBody(body) && isBuiltIn(spec.name)) return `${spec.name.toUpperCase()} is a built-in function, which a call would call instead`;
  return null;
}

/** One sheet's specs read into `table`, the first of two spellings in one scope kept. */
function addSheetNames(sheet: NamedSheet, isBuiltIn: (name: string) => boolean, table: MutableTable): void {
  nameSpecsOf(sheet.names).forEach((spec) => {
    const scope = spec.scope ?? "workbook";
    const reason = specProblem(spec, isBuiltIn);
    const holder = scope === "workbook" ? table.workbook : sheetMap(table, sheet.name);
    const key = spec.name.toUpperCase();
    const problem = reason ?? (holder.has(key) ? `${spec.name} is defined twice in the ${scope === "workbook" ? "workbook" : "sheet"}` : null);
    if (problem !== null) {
      table.problems.push({ name: spec.name, sheet: sheet.name, reason: problem });
      return;
    }
    const comment = typeof spec.comment === "string" ? { comment: spec.comment } : {};
    holder.set(key, { name: spec.name, body: withSheetOnReferences(definitionBody(spec.refersTo), sheet.name), sheet: sheet.name, scope, ...comment });
  });
}

interface MutableTable {
  workbook: Map<string, DefinedName>;
  sheets: Map<string, Map<string, DefinedName>>;
  problems: DefinedNameProblem[];
}

function sheetMap(table: MutableTable, sheetName: string): Map<string, DefinedName> {
  const key = sheetName.toUpperCase();
  const existing = table.sheets.get(key);
  if (existing) return existing;
  const created = new Map<string, DefinedName>();
  table.sheets.set(key, created);
  return created;
}

/** The names `sheets` define, and the ones that cannot be used. */
export function nameTableOf(sheets: readonly NamedSheet[], isBuiltIn: (name: string) => boolean): NameTable {
  const table: MutableTable = { workbook: new Map(), sheets: new Map(), problems: [] };
  sheets.forEach((sheet) => addSheetNames(sheet, isBuiltIn, table));
  return table;
}

/** Every usable name of `table`: the workbook's, then each sheet's own. */
export const everyName = (table: NameTable): DefinedName[] => [table.workbook, ...table.sheets.values()].flatMap((names) => Array.from(names.values()));

/** Whether `table` holds any name at all. */
export const hasNames = (table: NameTable): boolean => table.workbook.size > 0 || table.sheets.size > 0;

/** The names a formula on `sheetName` sees: the workbook's, and the sheet's own over them. */
export function namesSeenFrom(table: NameTable, sheetName: string | null): ReadonlyMap<string, DefinedName> {
  const own = sheetName === null ? undefined : table.sheets.get(sheetName.toUpperCase());
  return own === undefined ? table.workbook : new Map([...table.workbook, ...own]);
}

/** The name `sheetName` scopes to itself, written `Sheet!Name`, or undefined. */
export const sheetScopedName = (table: NameTable, sheetName: string, name: string): DefinedName | undefined =>
  table.sheets.get(sheetName.toUpperCase())?.get(name.toUpperCase());

/** The names a definition's own body sees: a sheet-scoped name's are its sheet's, a workbook name's the workbook's. */
export const namesSeenBy = (table: NameTable, defined: DefinedName): ReadonlyMap<string, DefinedName> =>
  defined.scope === "sheet" ? namesSeenFrom(table, defined.sheet) : table.workbook;
