import type { CellValue } from "./types";
import { holdsNumber, valueOfText } from "./numericCoercion";
import { monthFirstNumericDate, readingNow } from "./timeText";
import { parseDate } from "./date-parser";
import { compareText } from "./textCollation";
import { composedCharacterFold, hasWildcard, unescapedPattern, wildcardMatcher } from "./textFold";
import { wildcardTokens } from "./wildcardTokens";
import { blankReadings, CRITERIA_OPERATOR } from "./criteriaBlank";
import type { EqualityCriteria } from "./criteriaIndex";
import type { Ordering, OrderingCriteria } from "./criteriaOrderIndex";
import { isSpreadsheetErrorValue, spreadsheetError } from "./spreadsheet-errors";
import { valueCriteria, valueCriteriaMatcher } from "./criteriaValue";
import { FORMULA_ERROR_VALUES, isFormulaError } from "./formulaError";
import { requiredArg, toNumber, type FunctionContext } from "./registry";
import { differsFromNumber, numberSortsAs } from "./criteriaNumberCells";

const REGEXP_METACHARACTERS = /[.*+?^${}()|[\]\\]/;

const escapeRegExpChar = (char: string): string => (REGEXP_METACHARACTERS.test(char) ? `\\${char}` : char);

/** A wildcard pattern (`*`, `?`, `~` escaping either, wildcardTokens.ts) as a regular expression's source. */
const criteriaRegexSource = (pattern: string): string =>
  wildcardTokens(pattern, "criteria")
    .map(({ text, isWildcard }) => {
      if (!isWildcard) return Array.from(text, escapeRegExpChar).join("");
      return text === "*" ? ".*" : ".";
    })
    .join("");

/** How a criteria's text is matched: the fold a pattern and the texts are read with, and whether a
 *  pattern without a wildcard is read with it too (a lookup's) or compared as compareText does (a criteria's). */
export interface PatternReading {
  fold: (text: string) => string;
  foldsEveryPattern: boolean;
}

const CRITERIA_READING: PatternReading = { fold: composedCharacterFold, foldsEveryPattern: false };

/** Match text the way a criteria does: equal as compareText finds it, or, where the pattern holds a
 *  wildcard (`*` any run, `?` one character, `~` escaping the next), by the pattern once both are folded. */
function textMatcher(pattern: string, reading: PatternReading): (text: string) => boolean {
  if (reading.foldsEveryPattern || hasWildcard(pattern)) return wildcardMatcher(pattern, reading.fold);
  const literal = unescapedPattern(pattern);
  return (text) => compareText(text, literal) === 0;
}

/** A numeric criteria compares text as written, case aside: Excel's `"2"` skips "²", though `"2"="²"`. */
function writtenTextMatcher(pattern: string): (text: string) => boolean {
  const regex = new RegExp(`^${criteriaRegexSource(pattern)}$`, "iu");
  return (text) => regex.test(text);
}

const UNREADABLE_FORMULA = FORMULA_ERROR_VALUES.unknown;

/**
 * Helper to parse criteria for conditional functions like COUNTIF, SUMIF
 * Returns a comparison function that tests if a value matches the criteria
 */
export function parseCriteria(criteria: string, preferDDMMYYYY = false, reading: PatternReading = CRITERIA_READING): (value: CellValue) => boolean {
  // The criteria is the value its argument evaluated to, compared as written: its spaces and quotes
  // are part of it (`" x"` does not match `x`).
  // A bare `=` matches a blank cell and a bare `<>` any cell that is not blank.
  if (criteria === "=") return (v) => String(v) === "";
  if (criteria === "<>") return (v) => String(v) !== "";

  const [, op, value] = criteria.match(CRITERIA_OPERATOR) ?? [];
  if (op !== undefined && value !== undefined) {
    // The number after an operator may stand apart from it (`">= 5"`).
    const numValue = criteriaNumber(value.trim(), preferDDMMYYYY);

    // `=` compares like the bare criteria does — text as compareText does, with wildcards, or the
    // number, numeric text included. `<>` negates it, except that against a number it skips only
    // the numbers equal to it: Excel's `"=23"` counts the text "23" and so does its `"<>23"`.
    const equals = matchesTextOrNumber(value, preferDDMMYYYY, reading);
    // An ordering against a number compares number cells only (criteriaNumberCells.ts): Excel's `"<2"`
    // matches neither a blank, nor text, numeric text included. Against text it orders text cells, as `<` does.
    const ordered = isNaN(numValue) ? orderedText(value) : orderedNumber(numValue);
    switch (op) {
      case ">":
        return ordered((order) => order > 0);
      case ">=":
        return ordered((order) => order >= 0);
      case "<":
        return ordered((order) => order < 0);
      case "<=":
        return ordered((order) => order <= 0);
      case "=":
      case "==":
        return equals;
      case "!=":
      case "<>":
        return isNaN(numValue) ? (v) => !equals(v) : differsFromNumber(numValue);
      default:
        return () => false;
    }
  }

  return matchesTextOrNumber(criteria, preferDDMMYYYY, reading);
}

type OrderedMatcher = (test: (order: number) => boolean) => (value: CellValue) => boolean;

const orderedNumber =
  (target: number): OrderedMatcher =>
  (test) =>
    numberSortsAs(target, test);

/** Matchers of the text cells that sort against `criteriaText` as `test` asks, case-insensitively. */
// Text that begins with another operator (`">="` read as `>` then `=`) or names a logical value is
// left matching nothing, as before: how Excel orders against those is not settled.
const UNSETTLED_TEXT = /^(?:[<>=!]|true$|false$)/i;

const orderedText =
  (criteriaText: string): OrderedMatcher =>
  (test) =>
  (value) =>
    !UNSETTLED_TEXT.test(criteriaText) && typeof value === "string" && value !== "" && test(compareText(value, criteriaText));

/** The number a criteria compares against: a date's serial (cells hold dates as serials), a
 *  numeric-month date read as `monthFirstNumericDate` reads it, else the number the text holds,
 *  read as VALUE reads it (`"5%"` is 0.05, `"1,200"` is 1200, `"1/2"` this year's January 2,
 *  `"12:00"` 0.5). */
function criteriaNumber(text: string, preferDDMMYYYY: boolean): number {
  const reading = readingNow(preferDDMMYYYY);
  const numeric = monthFirstNumericDate(text, reading);
  const date = numeric === null ? parseDate(text, preferDDMMYYYY) : numeric.serial;
  return date ?? valueOfText(text, reading) ?? NaN;
}

/** A value matches when its text matches the criteria (as compareText compares, with
 *  wildcards) or, for a numeric criteria, when its number is equal. */
function matchesTextOrNumber(criteria: string, preferDDMMYYYY: boolean, reading: PatternReading): (value: CellValue) => boolean {
  const numCriteria = criteriaNumber(criteria, preferDDMMYYYY);
  const hasNumber = !isNaN(numCriteria);
  const matchesText = hasNumber ? writtenTextMatcher(criteria) : textMatcher(criteria, reading);
  // Text patterns match text (a boolean as its name), never a number: Excel's `"1*"` skips
  // the number 10, and `0` does not match a text cell that toNumber would read as 0. An error cell
  // equals no text or number (`"*"` skips #N/A), so only an inequality matches it.
  return (value) =>
    !isSpreadsheetErrorValue(value) &&
    ((typeof value !== "number" && matchesText(String(value))) || (hasNumber && holdsNumber(value) && toNumber(value) === numCriteria));
}

/** The text and number an equality criteria (`"apple"`, `"5"`, `"=5"`) compares, as parseCriteria
 *  reads it; null for any other criteria. */
export function equalityCriteria(criteria: string, preferDDMMYYYY = false): EqualityCriteria | null {
  if (criteria === "=" || criteria === "<>") return null;
  const [, op, value] = criteria.match(CRITERIA_OPERATOR) ?? [];
  if (op === undefined || value === undefined) return { text: criteria, number: criteriaNumber(criteria, preferDDMMYYYY) };
  return op === "=" || op === "==" ? { text: value, number: criteriaNumber(value, preferDDMMYYYY) } : null;
}

const ORDERINGS: readonly Ordering[] = [">", ">=", "<", "<="];
const isOrdering = (op: string): op is Ordering => ORDERINGS.some((ordering) => ordering === op);
const KNOWN_OPERATORS = new Set(["=", "==", "!=", "<>", ...ORDERINGS]);

/** The ordering a criteria (`">5"`, `"<=b"`, `"<>5"`) tests, as parseCriteria reads it; null for an
 *  equality, an inequality against text, or a criteria without an operator. */
export function orderingCriteria(criteria: string, preferDDMMYYYY = false): OrderingCriteria | null {
  const [, op, value] = criteria.match(CRITERIA_OPERATOR) ?? [];
  if (criteria === "=" || criteria === "<>" || op === undefined || value === undefined) return null;
  if (!KNOWN_OPERATORS.has(op)) return { against: "nothing" };
  const target = criteriaNumber(value.trim(), preferDDMMYYYY);
  if (!isOrdering(op)) return op === "<>" || op === "!=" ? (isNaN(target) ? null : { against: "differentNumber", target }) : null;
  if (!isNaN(target)) return { against: "number", ordering: op, target };
  return UNSETTLED_TEXT.test(value) ? { against: "nothing" } : { against: "text", ordering: op, target: value };
}

/** A criteria argument's matcher, and the equality or ordering it tests where it is one (null
 *  otherwise). The matcher reads "" as a blank cell; a cell holding a formula's empty text is matched
 *  by `matchesEmptyText`. */
export interface CriteriaMatch {
  matches: (value: CellValue) => boolean;
  equality: EqualityCriteria | null;
  ordering: OrderingCriteria | null;
  matchesEmptyText: boolean;
}

/** What a criteria argument evaluates to, an error raised on the way included (`"<>"&B1` with B1
 *  #N/A is #N/A). A formula that cannot be read (#ERROR!) still fails the call. */
function criteriaValueOf(context: FunctionContext, arg: string): CellValue {
  try {
    return context.evaluateFormula(arg);
  } catch (failure) {
    if (isFormulaError(failure) && failure.display !== UNREADABLE_FORMULA) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** The matcher and equality for the criteria argument at `index`. A criteria that is or names a
 *  logical or an error matches the cells holding it (`valueCriteria`), so an error is not the answer. */
export function criteriaMatchArg(context: FunctionContext, args: string[], index: number): CriteriaMatch {
  const criteria = criteriaValueOf(context, requiredArg(context, args, index));
  const value = valueCriteria(criteria);
  if (value) {
    const matches = valueCriteriaMatcher(value);
    return { matches, equality: null, ordering: null, matchesEmptyText: matches("") };
  }
  const text = String(criteria);
  const parsed = parseCriteria(text, context.preferDDMMYYYY);
  const { blank, emptyText } = blankReadings(text, parsed(""));
  return {
    matches: (cell) => (cell === "" ? blank : parsed(cell)),
    equality: equalityCriteria(text, context.preferDDMMYYYY),
    ordering: orderingCriteria(text, context.preferDDMMYYYY),
    matchesEmptyText: emptyText,
  };
}
