/**
 * A formula's sheet prefixes rewritten as Excel rewrites them when a sheet is renamed or deleted.
 * Renaming writes the new name wherever the old one is named (any case, quoted or not, either end of a
 * 3-D span), quoted only where the new name needs it. Deleting turns a reference to that sheet into
 * `#REF!`; a 3-D span loses the sheet, a deleted end moving one sheet inward in tab order. Text in
 * quotes or square brackets, and another workbook's sheet (`[1]Jan!A1`), are left alone. Pure.
 */

import { formulaTokens, isOther, type FormulaToken } from "./formulaTokens";
import { closingBracket, prefixAt, referenceAt, textOf, type FormulaReference } from "./formulaReferenceSpans";
import { sheetNameMatching, writtenSheetPrefix } from "./sheetNames";

/** A sheet renamed to `to`, or deleted; `sheet` is its name as the workbook holds it. */
export type SheetChange = { kind: "rename"; sheet: string; to: string } | { kind: "delete"; sheet: string };

/** What a prefix becomes: kept as written, written with these sheet names, or gone (`#REF!`). */
type PrefixOutcome = { kind: "same" } | { kind: "names"; names: string[] } | { kind: "gone" };

const SAME: PrefixOutcome = { kind: "same" };
const GONE: PrefixOutcome = { kind: "gone" };
const REF_ERROR = "#REF!";

/** A prefix after a rename: each name of the renamed sheet written as the new name. */
function renamedPrefix(written: readonly string[], sheetNames: readonly string[], change: { sheet: string; to: string }): PrefixOutcome {
  const renames = (name: string): boolean => sheetNameMatching(sheetNames, name) === change.sheet;
  if (!written.some(renames)) return SAME;
  return { kind: "names", names: written.map((name) => (renames(name) ? change.to : name)) };
}

/** A 3-D span's ends after `deleted` (its index in tab order) goes: a deleted end moves one sheet toward the other. */
function spanWithout(ends: readonly [number, number], deleted: number, sheetNames: readonly string[]): PrefixOutcome {
  const [first, last] = ends;
  if (first === deleted && last === deleted) return GONE;
  if (first !== deleted && last !== deleted) return SAME;
  const inward = (end: number, other: number): number => (end !== deleted ? end : end + Math.sign(other - end));
  const kept = [inward(first, last), inward(last, first)];
  const names = [...new Set(kept)].map((index) => sheetNames[index] ?? "");
  return { kind: "names", names };
}

/** A prefix after a sheet is deleted: gone when it names only that sheet; a span through it narrowed. */
function deletedPrefix(written: readonly string[], sheetNames: readonly string[], sheet: string): PrefixOutcome {
  const indexes = written.map((name) => sheetNames.indexOf(sheetNameMatching(sheetNames, name) ?? ""));
  const deleted = sheetNames.indexOf(sheet);
  const [first, last] = indexes;
  if (first === undefined || indexes.includes(-1) || deleted === -1) return SAME;
  if (last === undefined) return first === deleted ? GONE : SAME;
  return spanWithout([first, last], deleted, sheetNames);
}

function prefixOutcome(written: readonly string[], sheetNames: readonly string[], change: SheetChange): PrefixOutcome {
  return change.kind === "rename" ? renamedPrefix(written, sheetNames, change) : deletedPrefix(written, sheetNames, change.sheet);
}

/** Whether a reference reads a deleted sheet through either end's prefix, so it is `#REF!` as a whole. */
function referenceIsGone(reference: FormulaReference | null, sheetNames: readonly string[], change: SheetChange): reference is FormulaReference {
  if (reference === null) return false;
  const ends = reference.end === null ? [reference.start] : [reference.start, reference.end];
  return ends.some((end) => end.sheets.length > 0 && prefixOutcome(end.sheets, sheetNames, change).kind === "gone");
}

const OPERAND_KINDS: ReadonlySet<FormulaToken["kind"]> = new Set(["word", "number", "error"]);

/** The index past a spill operator (`A1#`) at `index`, which belongs to the reference before it. */
const pastSpill = (tokens: readonly FormulaToken[], index: number): number => (isOther(tokens[index], "#") ? index + 1 : index);

/** The text a rewritten prefix starting at `index` contributes, and the index past what it consumed. */
function rewrittenPrefix(
  tokens: readonly FormulaToken[],
  index: number,
  sheetNames: readonly string[],
  change: SheetChange,
): { text: string; next: number } | null {
  const prefix = prefixAt(tokens, index);
  if (prefix === null) return null;
  const outcome = prefixOutcome(prefix.sheets, sheetNames, change);
  if (outcome.kind === "names") return { text: writtenSheetPrefix(outcome.names), next: prefix.next };
  if (outcome.kind === "same") return { text: textOf(tokens, index, prefix.next), next: prefix.next };
  return { text: REF_ERROR, next: pastSpill(tokens, pastOperand(tokens, prefix.next)) };
}

/** The index past the name, cell or error a sheet prefix ending before `index` qualifies. */
function pastOperand(tokens: readonly FormulaToken[], index: number): number {
  const operand = tokens[index];
  return operand !== undefined && OPERAND_KINDS.has(operand.kind) ? index + 1 : index;
}

/** The index past a bracketed run and what it qualifies: a table's column (`Table1[Jan]`), or another
 *  workbook's sheet (`[1]Jan!A1`), which is not this workbook's sheet of that name. */
function pastBracketed(tokens: readonly FormulaToken[], index: number): number {
  const close = closingBracket(tokens, index);
  const reference = referenceAt(tokens, close);
  if (reference !== null) return close + reference.length;
  const prefix = prefixAt(tokens, close);
  return prefix === null ? close : pastOperand(tokens, prefix.next);
}

/** The text the tokens from `index` contribute, and the index past them. */
function stepAt(tokens: readonly FormulaToken[], index: number, sheetNames: readonly string[], change: SheetChange): { text: string; next: number } {
  if (isOther(tokens[index], "[")) {
    const next = pastBracketed(tokens, index);
    return { text: textOf(tokens, index, next), next };
  }
  const reference = referenceAt(tokens, index);
  if (referenceIsGone(reference, sheetNames, change)) return { text: REF_ERROR, next: pastSpill(tokens, index + reference.length) };
  return rewrittenPrefix(tokens, index, sheetNames, change) ?? { text: tokens[index]?.text ?? "", next: index + 1 };
}

/** `formula` with every sheet prefix following `change`; `sheetNames` are the workbook's sheets in tab order before it. */
export function withSheetChange(formula: string, sheetNames: readonly string[], change: SheetChange): string {
  const tokens = formulaTokens(formula);
  const out: string[] = [];
  for (let index = 0; index < tokens.length;) {
    const step = stepAt(tokens, index, sheetNames, change);
    out.push(step.text);
    index = step.next;
  }
  return out.join("");
}
