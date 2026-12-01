/**
 * A `where` condition: its types checked once against the columns, as Google's language checks
 * them before reading any row, then decided for each row. A comparison or a text test with a null
 * side is unknown, as in SQL (`not` of unknown is unknown), and a row is kept only where the
 * condition is true; `is null` is the way to find nulls.
 */

import type { ComparisonOperator, Condition, Operand, QueryValue, TextTest } from "./queryParse";
import { failQuery } from "./queryTokens";
import type { ColumnType } from "./queryTable";

/** The type of a column, by id; fails for an id the data has no column for. */
export type ColumnTypes = (id: string) => ColumnType;
/** A row's value in a column, by id. */
export type RowValues = (id: string) => QueryValue;

function operandType(operand: Operand, typeOf: ColumnTypes): ColumnType {
  if (operand.kind === "column") return typeOf(operand.id);
  if (typeof operand.value === "number") return "number";
  return typeof operand.value === "string" ? "string" : "boolean";
}

/** Fails when a comparison is between types, or a text test is not between texts. */
export function checkCondition(condition: Condition, typeOf: ColumnTypes): void {
  if (condition.kind === "and" || condition.kind === "or") return [condition.left, condition.right].forEach((side) => checkCondition(side, typeOf));
  if (condition.kind === "not") return checkCondition(condition.inner, typeOf);
  if (condition.kind === "null") return void operandType(condition.operand, typeOf);
  const [left, right] = [operandType(condition.left, typeOf), operandType(condition.right, typeOf)];
  if (left !== right) failQuery(`cannot compare ${left} with ${right}`);
  if (condition.kind === "text" && left !== "string") failQuery(`${condition.test} needs text`);
  if (condition.kind === "text" && (condition.test === "matches" || condition.test === "like") && condition.right.kind === "literal") {
    patternOf(condition.test, String(condition.right.value));
  }
}

/** Text compares by code unit, case and all, as Google's language compares it. */
export function compareValues(left: QueryValue, right: QueryValue): number {
  if (left === null || right === null) return Number(left !== null) - Number(right !== null);
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  const [a, b] = [String(left), String(right)];
  return a < b ? -1 : Number(a > b);
}

const OUTCOME: Readonly<Record<ComparisonOperator, (ordering: number) => boolean>> = {
  "=": (ordering) => ordering === 0,
  "!=": (ordering) => ordering !== 0,
  "<": (ordering) => ordering < 0,
  "<=": (ordering) => ordering <= 0,
  ">": (ordering) => ordering > 0,
  ">=": (ordering) => ordering >= 0,
};

const escapedForPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `like`'s % (any run) and _ (one character), or `matches`' regular expression, matching the whole text. */
export function patternOf(test: "matches" | "like", written: string): RegExp {
  const source = test === "like" ? Array.from(written, (char) => (char === "%" ? ".*" : char === "_" ? "." : escapedForPattern(char))).join("") : written;
  try {
    return new RegExp(`^(?:${source})$`, "su");
  } catch {
    return failQuery(`not a pattern: ${written}`);
  }
}

const TEXT_TESTS: Readonly<Record<TextTest, (text: string, other: string) => boolean>> = {
  contains: (text, other) => text.includes(other),
  "starts with": (text, other) => text.startsWith(other),
  "ends with": (text, other) => text.endsWith(other),
  matches: (text, other) => patternOf("matches", other).test(text),
  like: (text, other) => patternOf("like", other).test(text),
};

const valueOf = (operand: Operand, row: RowValues): QueryValue => (operand.kind === "column" ? row(operand.id) : operand.value);

/** SQL's three values: true, false, and null for unknown (a comparison with a null side). */
type Truth = boolean | null;

const both = (left: Truth, right: Truth): Truth => (left === false || right === false ? false : left === null || right === null ? null : true);
const either = (left: Truth, right: Truth): Truth => (left === true || right === true ? true : left === null || right === null ? null : false);

/** Whether `condition` is true, false or unknown for a row. */
function truthOf(condition: Condition, row: RowValues): Truth {
  if (condition.kind === "and") return both(truthOf(condition.left, row), truthOf(condition.right, row));
  if (condition.kind === "or") return either(truthOf(condition.left, row), truthOf(condition.right, row));
  if (condition.kind === "not") {
    const inner = truthOf(condition.inner, row);
    return inner === null ? null : !inner;
  }
  if (condition.kind === "null") return (valueOf(condition.operand, row) === null) !== condition.negated;
  const [left, right] = [valueOf(condition.left, row), valueOf(condition.right, row)];
  if (left === null || right === null) return null;
  if (condition.kind === "text") return TEXT_TESTS[condition.test](String(left), String(right));
  return OUTCOME[condition.operator](compareValues(left, right));
}

/** Whether a row is kept: `condition` is true for it, not false or unknown. */
export const holds = (condition: Condition, row: RowValues): boolean => truthOf(condition, row) === true;
