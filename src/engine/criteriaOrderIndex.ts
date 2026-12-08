/**
 * The rows an ordering criteria (`">5"`, `"<=b"`) or an inequality against a number (`"<>5"`) matches in
 * a range of stored texts and numbers, found from the cells sorted once rather than by testing every
 * cell: how many, which, and their total over another range when adding in any order gives the same sum.
 * It answers as parseCriteria matches: an ordering against a number compares the number cells only
 * (criteriaNumberCells.ts), one against text orders the cells holding text other than "" by compareText,
 * and `<>` against a number matches every cell but the numbers equal to it. Pure.
 */
import { compareText } from "./textCollation";
import { isRangeNumber } from "./numericCoercion";
import { isSpreadsheetErrorValue } from "./spreadsheet-errors";
import type { CellValue } from "./types";

export type Ordering = ">" | ">=" | "<" | "<=";

/** A criteria the index answers: an ordering against a number or a text, one that matches nothing,
 *  or `<>` against a number. */
export type OrderingCriteria =
  | { against: "number"; ordering: Ordering; target: number }
  | { against: "text"; ordering: Ordering; target: string }
  | { against: "nothing" }
  | { against: "differentNumber"; target: number };

/** The rows a criteria matches: how many, which (ascending), and the sum of another range's numbers in
 *  them, null when adding those in another order than the rows' could round differently. */
export interface OrderedMatch {
  count: number;
  rows: () => number[];
  sumOf: (values: readonly CellValue[]) => number | null;
}

/** The match of an ordering criteria; undefined when the cells cannot be ordered against it. */
export interface CriteriaOrderIndex {
  matching: (criteria: OrderingCriteria) => OrderedMatch | undefined;
}

/** Rows sorted by a key, and how a row's key compares with the criteria's target (negative, zero, positive). */
interface SortedRows {
  rows: readonly number[];
  sign: (row: number) => number;
}

const ORDER_TESTS: Readonly<Record<Ordering, (sign: number) => boolean>> = {
  ">": (sign) => sign > 0,
  ">=": (sign) => sign >= 0,
  "<": (sign) => sign < 0,
  "<=": (sign) => sign <= 0,
};

const ascending = (rows: readonly number[]): number[] => rows.toSorted((left, right) => left - right);

/** The first position of `rows` from which `holds` is true; it must be false, then true, along them. */
function firstHolding(rows: readonly number[], holds: (row: number) => boolean): number {
  const bounds = { low: 0, high: rows.length };
  while (bounds.low < bounds.high) {
    const middle = Math.floor((bounds.low + bounds.high) / 2);
    if (holds(rows[middle] ?? 0)) bounds.high = middle;
    else bounds.low = middle + 1;
  }
  return bounds.low;
}

/** The positions [from, to) of the sorted rows that the ordering matches: a tail for `>`, a head for `<`. */
function orderedSpan({ rows, sign }: SortedRows, ordering: Ordering): [number, number] {
  const test = ORDER_TESTS[ordering];
  if (ordering === ">" || ordering === ">=") return [firstHolding(rows, (row) => test(sign(row))), rows.length];
  return [0, firstHolding(rows, (row) => !test(sign(row)))];
}

/** The positions [from, to) of the sorted rows whose key equals the target. */
const equalSpan = (sorted: SortedRows): [number, number] => [orderedSpan(sorted, ">=")[0], orderedSpan(sorted, "<=")[1]];

const MAX_EXACT_TOTAL = Number.MAX_SAFE_INTEGER;

/** Whether every sum of the numbers of `values`, in any order, is exact: whole numbers whose sizes add up
 *  within the integers a double holds, and no error, which would be the answer instead. */
export function addsExactly(values: readonly CellValue[]): boolean {
  if (values.some(isSpreadsheetErrorValue)) return false;
  const numbers = values.filter(isRangeNumber).map(Number);
  return numbers.every(Number.isInteger) && numbers.reduce((total, value) => total + Math.abs(value), 0) <= MAX_EXACT_TOTAL;
}

/** Running totals of `values`' numbers taken in the order of `rows`, from 0. */
function runningTotals(rows: readonly number[], values: readonly CellValue[]): number[] {
  const totals = [0];
  rows.forEach((row, position) => {
    const value = values[row];
    totals.push((totals[position] ?? 0) + (isRangeNumber(value ?? "") ? Number(value) : 0));
  });
  return totals;
}

/** Sums over spans of one sorted order, the running totals made once per values range. */
function spanSums(rows: readonly number[]): (values: readonly CellValue[], [from, to]: [number, number]) => number | null {
  const made = new WeakMap<readonly CellValue[], number[] | null>();
  const totalsOf = (values: readonly CellValue[]): number[] | null => {
    if (!made.has(values)) made.set(values, addsExactly(values) ? runningTotals(rows, values) : null);
    return made.get(values) ?? null;
  };
  return (values, [from, to]) => {
    const totals = totalsOf(values);
    return totals ? (totals[to] ?? 0) - (totals[from] ?? 0) : null;
  };
}

/** The rows of a sorted order matched over [from, to), as an OrderedMatch over a range of `size` cells. */
function spanMatch(rows: readonly number[], span: [number, number], sums: ReturnType<typeof spanSums>, size: number): OrderedMatch {
  const [from, to] = span;
  return { count: to - from, rows: () => ascending(rows.slice(from, to)), sumOf: (values) => (values.length === size ? sums(values, span) : null) };
}

/** A sorted order of rows and its span sums. */
interface Order {
  rows: readonly number[];
  sums: ReturnType<typeof spanSums>;
}

/** Every row but those of a sorted order matched over [from, to); `whole` is every row in row order. */
function outsideSpanMatch({ rows, sums }: Order, span: [number, number], whole: Order): OrderedMatch {
  const [from, to] = span;
  const size = whole.rows.length;
  return {
    count: size - (to - from),
    rows: () => {
      const inside = new Set(rows.slice(from, to));
      return whole.rows.filter((row) => !inside.has(row));
    },
    sumOf: (values) => {
      const [all, part] = values.length === size ? [whole.sums(values, [0, size]), sums(values, span)] : [null, null];
      return all === null || part === null ? null : all - part;
    },
  };
}

const isNumberCell = (cell: string | number): cell is number => typeof cell === "number" && !Number.isNaN(cell);

/** The number cells' rows by value (the row breaking ties), or null when one is not finite. */
function numberOrder(cells: readonly (string | number)[]): number[] | null {
  const rows = cells.flatMap((cell, row) => (isNumberCell(cell) ? [row] : []));
  const valueAt = (row: number): number => Number(cells[row]);
  return rows.every((row) => Number.isFinite(valueAt(row))) ? rows.toSorted((left, right) => valueAt(left) - valueAt(right)) : null;
}

/** The rows of the cells holding text other than "", by compareText (the row breaking ties). */
function textOrder(cells: readonly (string | number)[]): number[] {
  const textAt = (row: number): string => String(cells[row]);
  return cells
    .flatMap((cell, row) => (typeof cell === "string" && cell !== "" ? [row] : []))
    .toSorted((left, right) => compareText(textAt(left), textAt(right)));
}

/** A sorted order made the first time it is needed, with its span sums. */
function lazyOrder(make: () => number[] | null): () => Order | null {
  const made: { order?: Order | null } = {};
  return () => {
    if (made.order === undefined) {
      const rows = make();
      made.order = rows && { rows, sums: spanSums(rows) };
    }
    return made.order;
  };
}

const NOTHING: OrderedMatch = { count: 0, rows: () => [], sumOf: () => 0 };

/** The order index of `cells`, each a text or a number, in row order. */
export function criteriaOrderIndex(cells: readonly (string | number)[]): CriteriaOrderIndex {
  const numbers = lazyOrder(() => numberOrder(cells));
  const texts = lazyOrder(() => textOrder(cells));
  const everyRow = lazyOrder(() => Array.from({ length: cells.length }, (_, row) => row));
  const numberSign = (target: number) => (row: number) => Math.sign(Number(cells[row]) - target);
  const matching = (criteria: OrderingCriteria): OrderedMatch | undefined => {
    if (criteria.against === "nothing") return NOTHING;
    if (criteria.against === "text") {
      const order = texts();
      const sign = (row: number): number => compareText(String(cells[row]), criteria.target);
      return order ? spanMatch(order.rows, orderedSpan({ rows: order.rows, sign }, criteria.ordering), order.sums, cells.length) : undefined;
    }
    const order = Number.isFinite(criteria.target) ? numbers() : null;
    if (!order) return undefined;
    const sorted = { rows: order.rows, sign: numberSign(criteria.target) };
    return criteria.against === "number"
      ? spanMatch(order.rows, orderedSpan(sorted, criteria.ordering), order.sums, cells.length)
      : outsideSpanMatch(order, equalSpan(sorted), everyRow() ?? order);
  };
  return { matching };
}
