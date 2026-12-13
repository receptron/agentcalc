/**
 * The base field and base item of each value field shown against one (Running Total In, Difference From,
 * % Difference From), as the tool writes them: `"baseField"`, a row or column field, and `"baseItem"`, an
 * item, `"(previous)"` or `"(next)"`, which the difference options need. Pure.
 */

import { isRecord } from "./guards";
import { cellIdentity } from "./functions/array-functions-math";
import { isBaseShowValuesAs } from "./pivotOptions";
import { RELATIVE_BASE_ITEMS, type PivotBase, type PivotItem, type PivotTable, type ShowValuesAs } from "./pivotSpec";

export const BASE_FIELD_PROBLEM =
  'a value shown as runningTotalIn, differenceFrom or percentDifferenceFrom needs a "baseField" naming one of its row or column fields';
export const BASE_ITEM_PROBLEM = `a value shown as differenceFrom or percentDifferenceFrom needs a "baseItem": an item, ${RELATIVE_BASE_ITEMS.map((item) => `"${item}"`).join(" or ")}`;

/** An item a cell can hold: text, a logical, or a finite number. */
const isPivotItem = (value: unknown): value is PivotItem =>
  typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value));

/** A value field's base as written, or why it cannot be read. */
function baseOf(raw: unknown, showAs: ShowValuesAs | null, axisFields: readonly string[]): PivotBase | null | string {
  if (!isBaseShowValuesAs(showAs)) return null;
  const written = isRecord(raw) ? raw : {};
  const field = typeof written["baseField"] === "string" ? written["baseField"].trim() : "";
  const named = axisFields.find((each) => cellIdentity(each) === cellIdentity(field));
  if (named === undefined) return BASE_FIELD_PROBLEM;
  if (showAs === "runningTotalIn") return { field: named };
  const item = written["baseItem"];
  return isPivotItem(item) && item !== "" ? { field: named, item } : BASE_ITEM_PROBLEM;
}

/** Each value field's base, kept only when some field has one; or why one cannot be read. */
export function readPivotBases(
  rawValues: unknown,
  showAs: readonly (ShowValuesAs | null)[] | undefined,
  axisFields: readonly string[],
): Pick<PivotTable, "bases"> | string {
  const raws: unknown[] = Array.isArray(rawValues) ? rawValues : [];
  const bases = raws.map((raw, index) => baseOf(raw, showAs?.[index] ?? null, axisFields));
  const problem = bases.find((base) => typeof base === "string");
  if (problem !== undefined) return problem;
  const kept = bases.filter((base) => typeof base !== "string");
  return kept.some((base) => base !== null) ? { bases: kept } : {};
}
