/**
 * The expressions of a QUERY query, as Google's Query Language has them: a column, a literal, an
 * aggregation of a column, a scalar function (year(), month() 0-based, quarter(), dayOfWeek() 1 for
 * Sunday, upper(), toDate(), dateDiff(), now() …) and the operators + - * /. A date is a serial
 * number here, so the date functions read numbers. A null argument gives null, as does a division by
 * zero. Types are checked once against the columns before any row is read. Pure.
 */

import { civilFromSerial, serialMoment, weekdayOfSerial } from "../serialCalendar";
import { failQuery } from "./queryTokens";
import type { ColumnType } from "./queryTable";

export type QueryValue = number | string | boolean | null;
export type AggregateName = "sum" | "avg" | "count" | "max" | "min";
export type ArithmeticOperator = "+" | "-" | "*" | "/";

export const SCALAR_NAMES = [
  "year",
  "month",
  "day",
  "hour",
  "minute",
  "second",
  "millisecond",
  "quarter",
  "dayOfWeek",
  "now",
  "dateDiff",
  "toDate",
  "upper",
  "lower",
] as const;
export type ScalarName = (typeof SCALAR_NAMES)[number];

export type Expression =
  | { kind: "column"; id: string }
  | { kind: "literal"; value: number | string | boolean }
  | { kind: "aggregate"; name: AggregateName; id: string }
  | { kind: "scalar"; name: ScalarName; args: Expression[] }
  | { kind: "arithmetic"; operator: ArithmeticOperator; left: Expression; right: Expression };

/** What a scalar function takes and gives. */
interface ScalarShape {
  takes: readonly ColumnType[];
  gives: ColumnType;
  apply: (args: readonly (number | string)[], now: number) => QueryValue;
}

const MS_PER_DAY = 86_400_000;
const MS_PER_SECOND = 1000;
const MONTHS_PER_QUARTER = 3;

const numberAt = (args: readonly (number | string)[], index: number): number => Number(args[index] ?? 0);
const textAt = (args: readonly (number | string)[], index: number): string => String(args[index] ?? "");

/** The calendar day of a serial, or null for one before Excel's calendar starts. */
const dayOf = (serial: number): { year: number; month: number; day: number } | null => (serial < 0 ? null : civilFromSerial(Math.floor(serial)));

const datePart =
  (part: (day: { year: number; month: number; day: number }) => number) =>
  (args: readonly (number | string)[]): QueryValue => {
    const day = dayOf(numberAt(args, 0));
    return day === null ? null : part(day);
  };

const clockPart =
  (part: "hour" | "minute" | "second") =>
  (args: readonly (number | string)[]): QueryValue =>
    numberAt(args, 0) < 0 ? null : serialMoment(numberAt(args, 0))[part];

const millisecondOf = (args: readonly (number | string)[]): QueryValue => {
  const serial = numberAt(args, 0);
  return serial < 0 ? null : Math.round((serial - Math.floor(serial)) * MS_PER_DAY) % MS_PER_SECOND;
};

const DATE: readonly ColumnType[] = ["number"];

const SCALARS: Readonly<Record<ScalarName, ScalarShape>> = {
  year: { takes: DATE, gives: "number", apply: datePart(({ year }) => year) },
  month: { takes: DATE, gives: "number", apply: datePart(({ month }) => month - 1) },
  day: { takes: DATE, gives: "number", apply: datePart(({ day }) => day) },
  quarter: { takes: DATE, gives: "number", apply: datePart(({ month }) => Math.floor((month - 1) / MONTHS_PER_QUARTER) + 1) },
  dayOfWeek: { takes: DATE, gives: "number", apply: (args) => (numberAt(args, 0) < 0 ? null : weekdayOfSerial(numberAt(args, 0)) + 1) },
  hour: { takes: DATE, gives: "number", apply: clockPart("hour") },
  minute: { takes: DATE, gives: "number", apply: clockPart("minute") },
  second: { takes: DATE, gives: "number", apply: clockPart("second") },
  millisecond: { takes: DATE, gives: "number", apply: millisecondOf },
  now: { takes: [], gives: "number", apply: (_args, now) => now },
  dateDiff: { takes: ["number", "number"], gives: "number", apply: (args) => Math.floor(numberAt(args, 0)) - Math.floor(numberAt(args, 1)) },
  toDate: { takes: DATE, gives: "number", apply: (args) => Math.floor(numberAt(args, 0)) },
  upper: { takes: ["string"], gives: "string", apply: (args) => textAt(args, 0).toUpperCase() },
  lower: { takes: ["string"], gives: "string", apply: (args) => textAt(args, 0).toLowerCase() },
};

/** The scalar function a word names, in any case, or undefined. */
export const scalarNamed = (word: string): ScalarName | undefined => SCALAR_NAMES.find((name) => name.toLowerCase() === word.toLowerCase());

/** How many arguments a scalar function takes. */
export const scalarArity = (name: ScalarName): number => SCALARS[name].takes.length;

/** The type of a column, by id; fails for an id the data has no column for. */
export type ColumnTypes = (id: string) => ColumnType;

const literalType = (value: number | string | boolean): ColumnType => (typeof value === "number" ? "number" : typeof value === "string" ? "string" : "boolean");

function aggregateType(name: AggregateName, type: ColumnType): ColumnType {
  if ((name === "sum" || name === "avg") && type !== "number") return failQuery(`${name} needs numbers`);
  return name === "count" ? "number" : type;
}

/** The type of an expression; fails where a function or operator is given a type it does not take. */
export function expressionType(expression: Expression, typeOf: ColumnTypes): ColumnType {
  if (expression.kind === "column") return typeOf(expression.id);
  if (expression.kind === "literal") return literalType(expression.value);
  if (expression.kind === "aggregate") return aggregateType(expression.name, typeOf(expression.id));
  if (expression.kind === "arithmetic") {
    const sides = [expressionType(expression.left, typeOf), expressionType(expression.right, typeOf)];
    return sides.every((type) => type === "number") ? "number" : failQuery(`${expression.operator} needs numbers`);
  }
  const shape = SCALARS[expression.name];
  const given = expression.args.map((arg) => expressionType(arg, typeOf));
  return given.every((type, index) => type === shape.takes[index]) ? shape.gives : failQuery(`${expression.name} is given the wrong type`);
}

const ARITHMETIC: Readonly<Record<ArithmeticOperator, (left: number, right: number) => number | null>> = {
  "+": (left, right) => left + right,
  "-": (left, right) => left - right,
  "*": (left, right) => left * right,
  "/": (left, right) => (right === 0 ? null : left / right),
};

/** An operator over two values: null when either is null or not a number. */
export function arithmetic(operator: ArithmeticOperator, left: QueryValue, right: QueryValue): QueryValue {
  return typeof left === "number" && typeof right === "number" ? ARITHMETIC[operator](left, right) : null;
}

/** A scalar function over its argument values: null when any is null. */
export function scalar(name: ScalarName, args: readonly QueryValue[], now: number): QueryValue {
  const present = args.filter((arg): arg is number | string => typeof arg === "number" || typeof arg === "string");
  return present.length === args.length ? SCALARS[name].apply(present, now) : null;
}

/** Whether two expressions are written alike: the same columns, functions, operators and literals. */
export const sameExpression = (left: Expression, right: Expression): boolean => expressionKey(left) === expressionKey(right);

/** A key for an expression, equal for two written alike. */
export function expressionKey(expression: Expression): string {
  if (expression.kind === "column") return `c:${expression.id}`;
  if (expression.kind === "literal") return `l:${JSON.stringify(expression.value)}`;
  if (expression.kind === "aggregate") return `a:${expression.name}(${expression.id})`;
  if (expression.kind === "scalar") return `s:${expression.name}(${expression.args.map(expressionKey).join(",")})`;
  return `o:(${expressionKey(expression.left)}${expression.operator}${expressionKey(expression.right)})`;
}

/** Whether an aggregation is part of the expression. */
export function hasAggregate(expression: Expression): boolean {
  if (expression.kind === "aggregate") return true;
  if (expression.kind === "scalar") return expression.args.some(hasAggregate);
  return expression.kind === "arithmetic" && (hasAggregate(expression.left) || hasAggregate(expression.right));
}

/** The ids of the columns an expression reads, aggregated or not. */
export function columnsRead(expression: Expression): string[] {
  if (expression.kind === "column" || expression.kind === "aggregate") return [expression.id];
  if (expression.kind === "scalar") return expression.args.flatMap(columnsRead);
  return expression.kind === "arithmetic" ? [...columnsRead(expression.left), ...columnsRead(expression.right)] : [];
}

const OPERATOR_NAMES: Readonly<Record<ArithmeticOperator, string>> = { "+": "sum", "-": "difference", "*": "product", "/": "quotient" };

/** The header Google gives an expression's column, from each column's own header: `year(Date)`, `sum Amount`,
 *  `product(Amount, 2)`. */
export function expressionHeader(expression: Expression, headerOf: (id: string) => string): string {
  if (expression.kind === "column") return headerOf(expression.id);
  if (expression.kind === "literal") return String(expression.value);
  if (expression.kind === "aggregate") return `${expression.name} ${headerOf(expression.id)}`.trim();
  if (expression.kind === "scalar") return `${expression.name}(${expression.args.map((arg) => expressionHeader(arg, headerOf)).join(", ")})`;
  return `${OPERATOR_NAMES[expression.operator]}(${expressionHeader(expression.left, headerOf)}, ${expressionHeader(expression.right, headerOf)})`;
}

/** What an expression's own part is worth where it is read: a row's cell, a group's key or aggregate; undefined to
 *  work it out from its parts. */
export type PartValue = (expression: Expression) => QueryValue | undefined;

/** The value of an expression where `part` reads its columns (and aggregations); `now` is now()'s serial. Fails for a
 *  part that cannot be read there, such as a column outside the groups of a grouped query. */
export function evaluated(expression: Expression, part: PartValue, now: number): QueryValue {
  const own = part(expression);
  if (own !== undefined) return own;
  if (expression.kind === "literal") return expression.value;
  if (expression.kind === "scalar")
    return scalar(
      expression.name,
      expression.args.map((arg) => evaluated(arg, part, now)),
      now,
    );
  if (expression.kind === "arithmetic") return arithmetic(expression.operator, evaluated(expression.left, part, now), evaluated(expression.right, part, now));
  return failQuery(expression.kind === "column" ? "a selected column must be grouped" : "an aggregation needs grouping");
}
