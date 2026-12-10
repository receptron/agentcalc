/**
 * HAS, HASANY and HASALL: whether values are among an array's elements. Strict about type (1 is not "1"
 * nor TRUE) and blind to case, as `=` and XMATCH compare. A blank is no element and an error in the array
 * matches nothing; an array or a list of values with no element is #CALC!, an error among the values the
 * answer. Pure.
 */

import { isBlankElement } from "../blankElement";
import type { BlankElement } from "../blankElementClass";
import { lookupTextKey } from "../lookupTextKey";
import { CALC_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { LookupCell } from "./lookup-math";

type ElementKey = string | number | boolean;

/** A blank cell (null) or a call's blank element. */
const isBlank = (value: LookupCell): value is BlankElement | null => value === null || isBlankElement(value);

/** The key a searchable value is found by: text by its collation key, numbers and logical values as they are. */
const keyOf = (value: LookupCell): ElementKey | null => {
  if (isBlank(value) || isSpreadsheetErrorValue(value)) return null;
  return typeof value === "string" ? lookupTextKey(value, "collation") : value;
};

const elementsOf = (cells: readonly LookupCell[]): LookupCell[] => cells.filter((cell) => !isBlank(cell));

type SearchedKeys = ReadonlySet<ElementKey> | SpreadsheetError;

// HAS over an array value is called once per value on the same array; a stored range's read is one
// array object while it is current (valueOnlyRange), so its keys are built once rather than per value.
const keysOfRead = new WeakMap<readonly LookupCell[], SearchedKeys>();

function keysOf(cells: readonly LookupCell[]): SearchedKeys {
  const elements = elementsOf(cells);
  if (elements.length === 0) return CALC_ERROR;
  return new Set(elements.map(keyOf).filter((key) => key !== null));
}

/** The keys of an array's elements, or #CALC! for an array with none. */
export function searchedKeys(cells: readonly LookupCell[]): SearchedKeys {
  const known = keysOfRead.get(cells);
  if (known !== undefined) return known;
  const keys = keysOf(cells);
  keysOfRead.set(cells, keys);
  return keys;
}

const isFound = (keys: ReadonlySet<ElementKey>, value: LookupCell): boolean => {
  const key = keyOf(value);
  return key !== null && keys.has(key);
};

/** HAS for one value: an error value is the answer, a blank one is not found. */
export function hasValue(cells: readonly LookupCell[], value: LookupCell): boolean | SpreadsheetError {
  if (isSpreadsheetErrorValue(value)) return value;
  const keys = searchedKeys(cells);
  return isSpreadsheetErrorValue(keys) ? keys : isFound(keys, value);
}

/** The values asked for, or the first error among them, or #CALC! where none is left past the blanks. */
function askedValues(values: readonly LookupCell[]): LookupCell[] | SpreadsheetError {
  const error = values.find(isSpreadsheetErrorValue);
  if (error !== undefined) return error;
  const asked = elementsOf(values);
  return asked.length === 0 ? CALC_ERROR : asked;
}

/** HASANY (`every` false) or HASALL (`every` true) of `values` among `cells`. */
export function hasValues(cells: readonly LookupCell[], values: readonly LookupCell[], every: boolean): boolean | SpreadsheetError {
  const keys = searchedKeys(cells);
  if (isSpreadsheetErrorValue(keys)) return keys;
  const asked = askedValues(values);
  if (isSpreadsheetErrorValue(asked)) return asked;
  return every ? asked.every((value) => isFound(keys, value)) : asked.some((value) => isFound(keys, value));
}
