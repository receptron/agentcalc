/**
 * A QUERY query read into its clauses, in the order Google's Query Language requires them:
 * select, where, group by, pivot, order by, limit, offset, label, format. An item of a clause is an
 * expression (queryExpressions.ts): `year(D)`, `sum(C)/count(C)`, `month(D)+1`.
 */

import { isExcelCalendarDay, serialFromCivil } from "../serialCalendar";
import { failQuery, QueryFailure, tokenize, type QueryToken } from "./queryTokens";
import { hasAggregate, scalarArity, scalarNamed, type AggregateName, type ArithmeticOperator, type Expression } from "./queryExpressions";

export type { AggregateName, QueryValue } from "./queryExpressions";

/** What a select, order by, label or format clause names, and a side of a where comparison. */
export type SelectItem = Expression;
export type Operand = Expression;
export type TextTest = "contains" | "starts with" | "ends with" | "matches" | "like";
export type ComparisonOperator = "=" | "!=" | "<" | "<=" | ">" | ">=";

export type Condition =
  | { kind: "and"; left: Condition; right: Condition }
  | { kind: "or"; left: Condition; right: Condition }
  | { kind: "not"; inner: Condition }
  | { kind: "compare"; operator: ComparisonOperator; left: Operand; right: Operand }
  | { kind: "null"; operand: Operand; negated: boolean }
  | { kind: "text"; test: TextTest; left: Operand; right: Operand };

export interface ParsedQuery {
  select: SelectItem[] | "all";
  where: Condition | null;
  groupBy: Expression[];
  pivot: Expression[];
  orderBy: { item: SelectItem; descending: boolean }[];
  limit: number | null;
  offset: number;
  labels: { item: SelectItem; text: string }[];
  /** Each formatted column and its pattern; the values stay as they are. */
  formats: { item: SelectItem; text: string }[];
}

interface Cursor {
  tokens: QueryToken[];
  at: number;
}

const AGGREGATES: readonly AggregateName[] = ["sum", "avg", "count", "max", "min"];
/** Google's reserved words: an id spelled like one is backquoted. */
const RESERVED = new Set([
  "and",
  "asc",
  "by",
  "date",
  "datetime",
  "desc",
  "false",
  "format",
  "group",
  "label",
  "limit",
  "not",
  "offset",
  "options",
  "or",
  "order",
  "pivot",
  "select",
  "timeofday",
  "timestamp",
  "true",
  "where",
]);
const COMPARISONS: Readonly<Record<string, ComparisonOperator>> = { "=": "=", "!=": "!=", "<>": "!=", "<": "<", "<=": "<=", ">": ">", ">=": ">=" };

const peek = (cursor: Cursor, ahead = 0): QueryToken | undefined => cursor.tokens[cursor.at + ahead];
const isWord = (token: QueryToken | undefined, word: string): boolean => token?.kind === "word" && token.text.toLowerCase() === word;
const isSymbol = (token: QueryToken | undefined, symbol: string): boolean => token?.kind === "symbol" && token.text === symbol;

function take(cursor: Cursor): QueryToken {
  const token = peek(cursor) ?? failQuery("the query ends too early");
  cursor.at += 1;
  return token;
}

/** Whether the next tokens are these words, taking them when they are. */
function acceptWords(cursor: Cursor, ...words: string[]): boolean {
  if (!words.every((word, ahead) => isWord(peek(cursor, ahead), word))) return false;
  cursor.at += words.length;
  return true;
}

function acceptSymbol(cursor: Cursor, symbol: string): boolean {
  if (!isSymbol(peek(cursor), symbol)) return false;
  cursor.at += 1;
  return true;
}

const expectSymbol = (cursor: Cursor, symbol: string): void => {
  if (!acceptSymbol(cursor, symbol)) failQuery(`expected ${symbol}`);
};

/** Items read by `read`, separated by commas. */
function commaList<T>(cursor: Cursor, read: (cursor: Cursor) => T): T[] {
  const items = [read(cursor)];
  while (acceptSymbol(cursor, ",")) items.push(read(cursor));
  return items;
}

function columnId(cursor: Cursor): string {
  const token = take(cursor);
  if (token.kind === "id") return token.text;
  if (token.kind === "word" && !RESERVED.has(token.text.toLowerCase())) return token.text;
  return failQuery("expected a column");
}

const aggregateNamed = (token: QueryToken | undefined): AggregateName | undefined =>
  token?.kind === "word" ? AGGREGATES.find((name) => name === token.text.toLowerCase()) : undefined;

/** An aggregation of one column: `sum(C)`. */
function aggregateCall(cursor: Cursor, name: AggregateName): Expression {
  cursor.at += 2;
  const id = columnId(cursor);
  expectSymbol(cursor, ")");
  return { kind: "aggregate", name, id };
}

/** A scalar function's call, `year(D)`, `dateDiff(D, E)`, `now()`, with as many arguments as it takes. */
function scalarCall(cursor: Cursor, word: string): Expression | null {
  const name = scalarNamed(word);
  if (name === undefined) return null;
  cursor.at += 2;
  const args = isSymbol(peek(cursor), ")") ? [] : commaList(cursor, expression);
  expectSymbol(cursor, ")");
  return args.length === scalarArity(name) ? { kind: "scalar", name, args } : failQuery(`${name} takes ${scalarArity(name)} argument(s)`);
}

/** A call written `name(`: an aggregation or a scalar function; null when the word names neither. */
function call(cursor: Cursor): Expression | null {
  const token = peek(cursor);
  if (token?.kind !== "word" || !isSymbol(peek(cursor, 1), "(")) return null;
  const aggregate = aggregateNamed(token);
  return aggregate === undefined ? scalarCall(cursor, token.text) : aggregateCall(cursor, aggregate);
}

/** One operand of an operator: a bracketed expression, a literal, a call or a column. */
function factor(cursor: Cursor): Expression {
  if (acceptSymbol(cursor, "(")) {
    const inner = expression(cursor);
    expectSymbol(cursor, ")");
    return inner;
  }
  return literal(cursor) ?? call(cursor) ?? { kind: "column", id: columnId(cursor) };
}

/** `left` followed by operators of one precedence and their operands, joined left to right. */
function operatorChain(cursor: Cursor, operators: readonly ArithmeticOperator[], next: (cursor: Cursor) => Expression, left: Expression): Expression {
  const token = peek(cursor);
  const operator = token?.kind === "symbol" ? operators.find((each) => each === token.text) : undefined;
  if (operator === undefined) return left;
  cursor.at += 1;
  return operatorChain(cursor, operators, next, { kind: "arithmetic", operator, left, right: next(cursor) });
}

const term = (cursor: Cursor): Expression => operatorChain(cursor, ["*", "/"], factor, factor(cursor));

/** An expression: * and / before + and -, each left to right. */
function expression(cursor: Cursor): Expression {
  return operatorChain(cursor, ["+", "-"], term, term(cursor));
}

/** A select, order by, label or format item: an expression that is not a lone literal. */
function selectItem(cursor: Cursor): SelectItem {
  const item = expression(cursor);
  return item.kind === "literal" ? failQuery("a selected item reads the data") : item;
}

/** A group by or pivot item: an expression without an aggregation. */
function keyItem(cursor: Cursor): Expression {
  const item = selectItem(cursor);
  return hasAggregate(item) ? failQuery("an aggregation cannot be grouped or pivoted") : item;
}

const DATE_LITERAL = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;

/** The serial of a `date 'yyyy-mm-dd'` literal; fails for a day Excel's calendar does not have. */
export function dateSerial(text: string): number {
  const [, y = 0, m = 0, d = 0] = (DATE_LITERAL.exec(text) ?? failQuery("a date is written yyyy-mm-dd")).map(Number);
  return isExcelCalendarDay(y, m, d) ? serialFromCivil(y, m, d) : failQuery("no such date");
}

/** The value of a literal token: a number, quoted text, true or false. */
function plainLiteral(token: QueryToken | undefined): number | string | boolean | undefined {
  if (token?.kind === "number" || token?.kind === "text") return token.value;
  if (isWord(token, "true") || isWord(token, "false")) return isWord(token, "true");
  return undefined;
}

function signedNumber(cursor: Cursor): number {
  cursor.at += 1;
  const token = take(cursor);
  return token.kind === "number" ? -token.value : failQuery("expected a number");
}

function dateLiteral(cursor: Cursor): number {
  const written = take(cursor);
  return written.kind === "text" ? dateSerial(written.value) : failQuery("a date is quoted");
}

function literal(cursor: Cursor): Operand | null {
  const plain = plainLiteral(peek(cursor));
  if (plain !== undefined) {
    cursor.at += 1;
    return { kind: "literal", value: plain };
  }
  if (isSymbol(peek(cursor), "-") && peek(cursor, 1)?.kind === "number") return { kind: "literal", value: signedNumber(cursor) };
  return acceptWords(cursor, "date") ? { kind: "literal", value: dateLiteral(cursor) } : null;
}

/** A side of a where comparison: an expression without an aggregation. */
function operand(cursor: Cursor): Operand {
  const side = expression(cursor);
  return hasAggregate(side) ? failQuery("a where condition cannot aggregate") : side;
}

const TEXT_TESTS: readonly (readonly [TextTest, readonly string[]])[] = [
  ["contains", ["contains"]],
  ["starts with", ["starts", "with"]],
  ["ends with", ["ends", "with"]],
  ["matches", ["matches"]],
  ["like", ["like"]],
];

function nullTest(cursor: Cursor, left: Operand): Condition {
  const negated = acceptWords(cursor, "not");
  if (!acceptWords(cursor, "null")) failQuery("expected null");
  return { kind: "null", operand: left, negated };
}

/** What follows the left operand of a condition: a comparison, a null test or a text test. */
function comparison(cursor: Cursor): Condition {
  const left = operand(cursor);
  if (acceptWords(cursor, "is")) return nullTest(cursor, left);
  const test = TEXT_TESTS.find(([, words]) => acceptWords(cursor, ...words));
  if (test) return { kind: "text", test: test[0], left, right: operand(cursor) };
  const symbol = take(cursor);
  const operator = symbol.kind === "symbol" ? COMPARISONS[symbol.text] : undefined;
  return { kind: "compare", operator: operator ?? failQuery("expected a comparison"), left, right: operand(cursor) };
}

/** A bracketed condition, `(A = 1 or B = 2)`, or null when the bracket opens an expression, `(C + 1) > 2`. */
function bracketedCondition(cursor: Cursor): Condition | null {
  const start = cursor.at;
  try {
    cursor.at += 1;
    const inner = orCondition(cursor);
    expectSymbol(cursor, ")");
    return inner;
  } catch (failure) {
    if (!(failure instanceof QueryFailure)) throw failure;
    cursor.at = start;
    return null;
  }
}

function primary(cursor: Cursor): Condition {
  if (acceptWords(cursor, "not")) return { kind: "not", inner: primary(cursor) };
  return (isSymbol(peek(cursor), "(") ? bracketedCondition(cursor) : null) ?? comparison(cursor);
}

function andCondition(cursor: Cursor): Condition {
  const left = primary(cursor);
  return acceptWords(cursor, "and") ? { kind: "and", left, right: andCondition(cursor) } : left;
}

function orCondition(cursor: Cursor): Condition {
  const left = andCondition(cursor);
  return acceptWords(cursor, "or") ? { kind: "or", left, right: orCondition(cursor) } : left;
}

function count(cursor: Cursor): number {
  const token = take(cursor);
  return token.kind === "number" && Number.isInteger(token.value) ? token.value : failQuery("expected a whole number");
}

function orderItem(cursor: Cursor): { item: SelectItem; descending: boolean } {
  const item = selectItem(cursor);
  if (acceptWords(cursor, "desc")) return { item, descending: true };
  acceptWords(cursor, "asc");
  return { item, descending: false };
}

/** An item and the quoted text after it: a label, or a format's pattern. */
function quotedItem(cursor: Cursor): { item: SelectItem; text: string } {
  const item = selectItem(cursor);
  const token = take(cursor);
  return { item, text: token.kind === "text" ? token.value : failQuery("a label or format is quoted text") };
}

const selectList = (cursor: Cursor): SelectItem[] | "all" => (acceptSymbol(cursor, "*") ? "all" : commaList(cursor, selectItem));

/** `query` read into its clauses; fails (QueryFailure) for anything Google's language would not take
 *  or this implementation does not support. Object properties are read in the order written. */
export function parseQuery(query: string): ParsedQuery {
  const cursor: Cursor = { tokens: tokenize(query), at: 0 };
  const parsed: ParsedQuery = {
    select: acceptWords(cursor, "select") ? selectList(cursor) : "all",
    where: acceptWords(cursor, "where") ? orCondition(cursor) : null,
    groupBy: acceptWords(cursor, "group", "by") ? commaList(cursor, keyItem) : [],
    pivot: acceptWords(cursor, "pivot") ? commaList(cursor, keyItem) : [],
    orderBy: acceptWords(cursor, "order", "by") ? commaList(cursor, orderItem) : [],
    limit: acceptWords(cursor, "limit") ? count(cursor) : null,
    offset: acceptWords(cursor, "offset") ? count(cursor) : 0,
    labels: acceptWords(cursor, "label") ? commaList(cursor, quotedItem) : [],
    formats: acceptWords(cursor, "format") ? commaList(cursor, quotedItem) : [],
  };
  if (cursor.at !== cursor.tokens.length) failQuery("unexpected text after the query");
  return parsed;
}
