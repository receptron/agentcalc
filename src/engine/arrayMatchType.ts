/**
 * MATCH given an array of lookup values reads a match type other than -1, 0 and 1 by its sign, as
 * Excel does: `MATCH(A1:A2,D1:D3,2)` searches each element as match type 1 would. With one lookup
 * value such a match type stays #N/A. The call is rewritten with the match type it is read as before
 * it is taken element by element, since an element's call can no longer tell it came from an array,
 * and so that a match type that draws (`2.4*RAND()`, `TEXT(RAND(),"0")`, `IF(RAND()<0.4,NA(),1)`) is calculated once per
 * MATCH call.
 */
import type { FormulaValue } from "./types";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import { renderOperand } from "./expressionText";
import { bracketedOperand } from "./numberOperand";
import { answersOnlyValues } from "./valueAnswer";
import { withOneValueHoldsWritten } from "./oneValueHolds";

const LOOKUP_VALUE_PLACE = 0;
const MATCH_TYPE_PLACE = 2;
const MATCH_ARGUMENT_COUNT = 3;
const WRITTEN_AS_READ = new Set(["-1", "0", "1"]);

/** The match type MATCH searches an array of lookup values with: truncated, then 1 or -1 past them. */
export function arrayLookupMatchType(matchType: number): number {
  const whole = Math.trunc(matchType);
  return Number.isFinite(whole) && Math.abs(whole) > 1 ? Math.sign(whole) : whole;
}

/** What `matchCallOverArray` needs of a MATCH call: its name as written, its arguments, whether the
 *  argument at a place (from 0) is an array the call is taken element by element over, and how an
 *  argument evaluates. */
export interface LiftedCall {
  name: string;
  args: readonly string[];
  liftsAt: (place: number) => boolean;
  evaluate: (arg: string) => FormulaValue;
  /** Whether a match type that is no number may be written as its value: it names only sheets the workbook has (a
   *  missing one's #REF! is read only by the call) and may draw no chart, through a callback or Database criteria
   *  included (the call's own reading draws it last). */
  writableAsValue: (text: string) => boolean;
  /** Whether `text` names only sheets the workbook has. */
  onKnownSheets: (text: string) => boolean;
  /** Whether `name` is a built-in function a formula may write, for telling a match type that answers only values. */
  isPublicBuiltIn: (name: string) => boolean;
  /** Whether the argument at a place may be an array the call is taken over, each held value (`LET.VALUE(n)`) marked as
   *  answering one value read as that value written in place (oneValueHolds.ts). */
  liftsBeyondHeldValuesAt: (place: number) => boolean;
  /** Whether the call is evaluated for an element of another call taken element by element (elementCalls.ts). */
  withinElements: boolean;
}

/** The MATCH call with its match type written as calculated (`writtenMatchType`), when its lookup value is an
 *  array and its match type not written as -1, 0 or 1; null to evaluate the call as written. */
export function matchCallOverArray({ name, args, liftsBeyondHeldValuesAt, evaluate, writableAsValue, isPublicBuiltIn }: LiftedCall): string | null {
  const matchTypeText = (args[MATCH_TYPE_PLACE] ?? "").trim();
  if (args.length !== MATCH_ARGUMENT_COUNT || matchTypeText === "" || WRITTEN_AS_READ.has(matchTypeText)) return null;
  if (!liftsBeyondHeldValuesAt(LOOKUP_VALUE_PLACE) || liftsBeyondHeldValuesAt(MATCH_TYPE_PLACE)) return null;
  const matchType = evaluate(matchTypeText);
  if (typeof matchType !== "number" && !writableAsValue(matchTypeText)) return null;
  const readType = writtenMatchType(
    matchType,
    isSpreadsheetErrorValue(matchType) && answersOnlyValues(withOneValueHoldsWritten(matchTypeText), isPublicBuiltIn),
  );
  if (readType === null || readType === matchTypeText) return null;
  return `${name}(${args.slice(0, MATCH_TYPE_PLACE).join(",")},${readType})`;
}

/** A match type as the rewritten call writes it: a finite number as `arrayLookupMatchType` reads it, a text or a
 *  logical value as itself, an error as its literal where `errorIsItself` (the match type answers only values: a
 *  reference to an error cell is #REF!, not the error), for MATCH to read as it reads any; null for anything else, read again. */
function writtenMatchType(matchType: FormulaValue, errorIsItself: boolean): string | null {
  if (typeof matchType === "number") return Number.isFinite(matchType) ? String(arrayLookupMatchType(matchType)) : null;
  if (isSpreadsheetErrorValue(matchType)) return errorIsItself ? matchType.code : null;
  return writtenTextOrLogical(matchType);
}

/** A text or a logical value as a call's argument writes it, for the call to read as it reads any; null otherwise. */
export function writtenTextOrLogical(value: FormulaValue): string | null {
  if (typeof value === "string") return renderOperand(value);
  return typeof value === "boolean" ? bracketedOperand(value) : null;
}
