/**
 * A reference expression held back from being read ahead, written in its formula as `LET.VALUE(-n)` so every rewrite,
 * retry and lift copies it as it is. It is resolved the first time a reader commits to it, once, and every later read
 * answers what that one did: the reference's text, or its error's. Pure apart from the store, which a holding scope
 * (`withHoldings` in functions/let-lambda.ts) fills and releases.
 */

import { HELD_VALUE } from "./boundNames";
import { isFormulaError } from "./formulaError";
import { blankedLiterals } from "./percentOperator";
import { stripOuterParens } from "./outerParens";
import { REF_ERROR } from "./spreadsheet-errors";

/** Resolves a held reference, the one time it is read, to the reference written as text or its error's code. */
export type ReferenceResolver = () => string;

type Entry = { state: "pending"; resolve: ReferenceResolver } | { state: "resolving" } | { state: "resolved"; text: string };

const occurrences = new Map<number, Entry>();

const HELD_CALL = HELD_VALUE.replace(".", String.raw`\.`);
const TOKEN = new RegExp(String.raw`^${HELD_CALL}\(\s*-(\d+)\s*\)$`, "i");
const TOKEN_AT = new RegExp(String.raw`${HELD_CALL}\(\s*-\d+\s*\)`, "iy");
const TOKEN_ANYWHERE = new RegExp(String.raw`${HELD_CALL}\(\s*-\d+\s*\)`, "i");

/** The text standing for a reference held as `id`, resolved by `resolve` when first read. */
export function reserveReference(id: number, resolve: ReferenceResolver): string {
  occurrences.set(id, { state: "pending", resolve });
  return `${HELD_VALUE}(-${id})`;
}

/** Forgets the reference held as `id`. */
export const releaseOccurrence = (id: number): void => {
  occurrences.delete(id);
};

/** Whether a held reference is written at `at` of literal-blanked text: something that may not yet be read, which
 *  nothing may read ahead of its turn. */
export function writesOccurrenceAt(blanked: string, at: number): boolean {
  TOKEN_AT.lastIndex = at;
  return TOKEN_AT.test(blanked);
}

/** Whether a held reference is written anywhere in `text`, literals aside. */
export const writesOccurrence = (text: string): boolean => TOKEN_ANYWHERE.test(blankedLiterals(text));

/** The number of the held reference that `text` is whole, brackets around it aside, or null. */
export function occurrenceNumber(text: string): number | null {
  const digits = TOKEN.exec(stripOuterParens(text.trim()).trim())?.[1];
  return digits === undefined ? null : Number(digits);
}

/** What the held reference `id` reads as, resolved the first time; #REF! when it was released, or is read again while
 *  it is being resolved. */
export function committedOccurrence(id: number): string {
  const entry = occurrences.get(id);
  if (entry === undefined || entry.state === "resolving") return REF_ERROR.code;
  if (entry.state === "resolved") return entry.text;
  occurrences.set(id, { state: "resolving" });
  const text = resolvedOnce(entry.resolve, id);
  occurrences.set(id, { state: "resolved", text });
  return text;
}

/** `resolve`'s answer, a formula's failure kept as its error so it is not resolved again; any other failure leaves the
 *  entry released. */
function resolvedOnce(resolve: ReferenceResolver, id: number): string {
  try {
    return resolve();
  } catch (failure) {
    if (isFormulaError(failure)) return failure.display;
    occurrences.delete(id);
    throw failure;
  }
}

/** What a reader reads for `text`: the reference or error a held reference written whole resolved to, or null for any
 *  other text. */
export function committedReference(text: string): string | null {
  const id = occurrenceNumber(text);
  return id === null ? null : committedOccurrence(id);
}
