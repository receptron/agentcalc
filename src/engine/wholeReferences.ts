/**
 * Whole-column (`A:A`, `B:D`) and whole-row (`1:1`, `2:5`) references, rewritten as a bounded
 * range: `A:A` becomes `A1:A<last row>`, `1:1` becomes `A1:<last column>1`, where the last row is
 * the tallest data among the sheets the formula's whole columns name (the last column likewise).
 * Everything past a sheet's data is blank, so the cells read are Excel's, two whole references
 * still pair cell for cell, and every reader downstream sees an ordinary `A1:B2` range. A reference
 * answered from the grid's size alone (gridSizedReading.ts: `ROWS(A:A)`, `INDEX(A:A,10)`) is written
 * out to the whole grid instead, as Excel's is: nothing past the data is built from it. One a call passes to a range
 * operator beside it (passedWholeLine.ts), where the formula permits it, is bounded too, and stands for the whole line only
 * once the call has passed it (`boundWithPassedLines`), so a call that passes nothing is read as the bounded text says.
 */

import { columnToIndex, indexToColumn } from "./parser";
import { UNQUOTED_SHEET_NAME } from "./sheetReference";
import { EXCEL_COLUMNS, EXCEL_ROWS } from "./excelGrid";
import { readsGridSize } from "./gridSizedReading";
import { passedBesideRange, passingBrackets } from "./passedWholeLine";
import { isTooLargeToLayOut } from "./functions/completeRows";
import type { TakesLetArguments } from "./plainLetReference";

/** How far a sheet's data reaches: the number of rows, and the longest row's length. */
export interface SheetExtent {
  rows: number;
  columns: number;
}

/** The last column (0-based) a whole-column reference covers, or the last row (0-based) a
 *  whole-row one does: as far as a table spilled from another cell would have to reach to matter. */
export interface ExtentReach {
  lastColumn?: number;
  lastRow?: number;
}

/** The extent of the sheet a reference names (`null` for the formula's own sheet), or null when there is no such sheet. */
export type ExtentOf = (sheetName: string | null, reach?: ExtentReach) => SheetExtent | null;

// An optional sheet prefix (`Data!`, `'My Sheet'!`), then two column letters or two row numbers
// joined by a colon, standing alone as an operand: only what may sit beside an operand can touch
// it, so a reference glued to another token (`A:B1`, `A:A:A`, `x.1:1`, `A:B(`) is left as written.
const SHEET_PREFIX = String.raw`(?:'((?:[^']|'')+)'|(${UNQUOTED_SHEET_NAME}))!`;
const BEFORE_OPERAND = String.raw`[(,+\-*/^&=<>\s]`;
const AFTER_OPERAND = String.raw`[),+\-*/^&=<>\s]`;
const WHOLE_REFERENCE = new RegExp(
  String.raw`(?<=^|${BEFORE_OPERAND})(?:${SHEET_PREFIX})?(?:(\$?[A-Za-z]{1,3}):(\$?[A-Za-z]{1,3})|(\$?\d+):(\$?\d+))(?=$|${AFTER_OPERAND})`,
  "gu",
);

const withoutAnchor = (part: string): string => part.replace("$", "").toUpperCase();

/** The two ends in order, as Excel reads `B:A` as `A:B` and `5:2` as `2:5`. */
const inOrder = ([first, last]: [string, string], place: (end: string) => number): [string, string] => {
  const ends: [string, string] = [withoutAnchor(first), withoutAnchor(last)];
  return place(ends[0]) <= place(ends[1]) ? ends : [ends[1], ends[0]];
};

interface WholeReference {
  whole: string;
  sheetName: string | null;
  columns?: [string, string];
  rows?: [string, string];
  /** Answered from the grid's size alone, so written out to the whole grid; it pairs with nothing. */
  readsGrid: boolean;
  /** Passed to a range operator beside the call around it (passedWholeLine.ts). */
  passed: boolean;
}

/** How whole references a call passes to a range operator are read: LET's argument count, and whether the formula,
 *  with every whole reference bounded to the data, permits writing them out to the whole grid. */
export interface PassedLines {
  takesLetArguments: TakesLetArguments;
  permits: (bounded: string) => boolean;
}

export const NO_PASSED_LINES: PassedLines = { takesLetArguments: () => false, permits: () => false };

/** Whether `start` to `end` of the text read is a whole reference a call passes to a range operator. */
type PassedAt = (start: number, end: number) => boolean;

/** Whether a whole line spanning `count` columns (`byColumns`) or rows lays out within the engine's cap: one past it
 *  is refused for its size wherever it is read cell by cell, so it is never written out to the grid here. */
const lineLaysOut = (count: number, byColumns: boolean): boolean =>
  !(byColumns ? isTooLargeToLayOut(EXCEL_ROWS, count) : isTooLargeToLayOut(count, EXCEL_COLUMNS));

const spanOf = ([first, last]: [string, string], place: (end: string) => number): number => Math.abs(place(last) - place(first)) + 1;

/** The size every whole reference of one formula is bounded to: its tallest sheet's rows for a
 *  whole column, its widest sheet's columns for a whole row. Excel's whole references all span the
 *  full axis, so two of them pair cell for cell whatever their sheets hold. */
interface CommonSize {
  rows: number;
  columns: number;
}

const referenceOf = (match: RegExpMatchArray, text: string, passedAt: PassedAt | null): WholeReference => {
  const [whole, quotedSheet, plainSheet, firstColumn, lastColumn, firstRow, lastRow] = match;
  const start = match.index ?? 0;
  const columns = firstColumn && lastColumn ? inOrder([firstColumn, lastColumn], columnToIndex) : undefined;
  const rows = firstRow && lastRow ? inOrder([firstRow, lastRow], Number) : undefined;
  const axis = { byRows: rows !== undefined, oneLine: (columns ?? rows)?.[0] === (columns ?? rows)?.[1] };
  return {
    whole,
    sheetName: quotedSheet?.replace(/''/g, "'") ?? plainSheet ?? null,
    columns,
    rows,
    readsGrid: readsGridSize(text.slice(0, start), text.slice(start + whole.length), axis),
    passed:
      passedAt !== null &&
      lineLaysOut(spanOf(columns ?? rows ?? ["1", "1"], columns ? columnToIndex : Number), columns !== undefined) &&
      passedAt(start, start + whole.length),
  };
};

/** The extent of the sheet one whole reference names, read as far as the reference reaches. */
const extentFor = ({ sheetName, columns, rows }: WholeReference, extentOf: ExtentOf): SheetExtent | null =>
  columns ? extentOf(sheetName, { lastColumn: columnToIndex(columns[1]) }) : extentOf(sheetName, { lastRow: Number(rows?.[1] ?? 1) - 1 });

// An empty sheet still has its first row and column, so a bounded range is never inverted.
const SMALLEST_SIZE: CommonSize = { rows: 1, columns: 1 };

/** The common size of the whole references whose sheets exist and whose cells are read. */
function commonSizeOf(references: WholeReference[], extents: (SheetExtent | null)[]): CommonSize {
  const read = references.flatMap(({ columns, readsGrid }, index) => {
    const extent = extents[index];
    return extent && !readsGrid ? [{ isColumn: Boolean(columns), extent }] : [];
  });
  return {
    rows: Math.max(SMALLEST_SIZE.rows, ...read.filter(({ isColumn }) => isColumn).map(({ extent }) => extent.rows)),
    columns: Math.max(SMALLEST_SIZE.columns, ...read.filter(({ isColumn }) => !isColumn).map(({ extent }) => extent.columns)),
  };
}

/** The bounded form of one whole reference. */
function boundedReference({ whole, columns, rows }: WholeReference, size: CommonSize): string {
  const prefix = whole.slice(0, whole.lastIndexOf("!") + 1);
  if (columns) return `${prefix}${columns[0]}1:${columns[1]}${size.rows}`;
  const [firstRow, lastRow] = rows ?? ["1", "1"];
  return `${prefix}A${firstRow}:${indexToColumn(size.columns - 1)}${lastRow}`;
}

const GRID_SIZE: CommonSize = { rows: EXCEL_ROWS, columns: EXCEL_COLUMNS };

/** The bounded form of one whole reference, or the reference as written when its sheet is missing. */
function boundedOrWritten(reference: WholeReference, extent: SheetExtent | null, size: CommonSize): string {
  if (!extent) return reference.whole;
  return boundedReference(reference, reference.readsGrid ? GRID_SIZE : size);
}

const outsideLiterals = (index: number): boolean => index % 2 === 0;
const LITERAL_PARTS = /("(?:[^"]|"")*(?:"|$))/;

/** How `code` tells a passed whole reference, its brackets read once; null where `lines` passes none or no call there may. */
function passedIn(code: string, lines: PassedLines): PassedAt | null {
  const brackets = lines === NO_PASSED_LINES ? null : passingBrackets(code);
  return brackets === null ? null : (start, end) => passedBesideRange(code, start, end, brackets, lines.takesLetArguments);
}

const wholeReferencesIn = (code: string, lines: PassedLines): WholeReference[] => {
  const matches = [...code.matchAll(WHOLE_REFERENCE)];
  const passedAt = matches.length === 0 ? null : passedIn(code, lines);
  return matches.map((match) => referenceOf(match, code, passedAt));
};

/** Whether the passed ones of `references` may stand for their whole lines: one is passed, every other is read from the
 *  grid's size (a line bounded to the data beside one spanning the grid would pair with it no longer), and `permits`
 *  admits `bounded`. */
const passesLines = (references: WholeReference[], bounded: string, permits: PassedLines["permits"]): boolean =>
  references.some(({ passed }) => passed) && references.every(({ passed, readsGrid }) => passed || readsGrid) && permits(bounded);

const NO_LINES: ReadonlyMap<string, string> = new Map();

/** Each passed line of `references` as bounded to the data, upper-cased, and written out to the grid; none where a line's
 *  sheet is missing, two lines bound to one text (`D!A:A` and `D!1:1` over one cell), or a line's bounded text is written
 *  in `bounded` anywhere it is not passed, so no other reference widens. */
function passedLinesOf(references: WholeReference[], extents: (SheetExtent | null)[], bounded: string): ReadonlyMap<string, string> {
  const size = commonSizeOf(references, extents);
  if (references.some(({ passed }, index) => passed && (extents[index] ?? null) === null)) return NO_LINES;
  const pairs = references
    .filter(({ passed }) => passed)
    .map((reference): [string, string] => [boundedReference(reference, size).toUpperCase(), boundedReference(reference, GRID_SIZE)]);
  const lines = new Map(pairs);
  const written = operandCounts(bounded);
  const passedCounts = countsOf(pairs.map(([key]) => key));
  const alone = pairs.every(([key, grid]) => lines.get(key) === grid);
  const writtenOnce = [...passedCounts].every(([key, count]) => written.get(key) === count);
  return alone && writtenOnce && everyPassingCallPasses(bounded, lines) ? lines : NO_LINES;
}

const PASSING_CALL = /(?<![\w.$])(?:LET|IFERROR|IFNA)\(/gi;
const FLAT_PASSING_CALL = /(?<![\w.$])(?:LET|IFERROR|IFNA)\(([^()]*)\)/gi;

/** Whether every LET, IFERROR and IFNA of `bounded` holds no call and writes a line of `lines`, as a passing one does:
 *  the evaluator rewrites what a call holds before it passes it (a LET's bindings substituted, `B1:TAKE(B3,1)` read as
 *  `B1:B3`), so a call whose rewrite spells a passed line would widen. */
const everyPassingCallPasses = (bounded: string, lines: ReadonlyMap<string, string>): boolean =>
  [...bounded.matchAll(FLAT_PASSING_CALL)].filter(([, inner = ""]) => [...operandCounts(inner).keys()].some((key) => lines.has(key))).length ===
  (bounded.match(PASSING_CALL) ?? []).length;

// A bounded range as an operand, perhaps on a sheet: no part of a longer name, reference or call.
const BOUNDED_OPERAND = /(?<![\w$.!:'])(?:'(?:[^']|'')+'!|[A-Z_][\w.]*!)?[A-Z]+\d+:[A-Z]+\d+(?![\w$(:!])/gi;

/** How many times each bounded range stands as an operand of `text`, upper-cased. */
export const operandCounts = (text: string): ReadonlyMap<string, number> => countsOf(text.match(BOUNDED_OPERAND) ?? [], (each) => each.toUpperCase());

/** The whole line `lines` holds for `reference` where `call`, the call that passed it, writes it as an operand. */
export function widenedLine(lines: ReadonlyMap<string, string> | undefined, reference: string, call: string): string {
  const key = reference.trim().toUpperCase();
  const line = lines?.get(key);
  return line !== undefined && operandCounts(call).has(key) ? line : reference;
}

const countsOf = (items: readonly string[], keyOf = (each: string): string => each): Map<string, number> =>
  items.reduce((counts, each) => counts.set(keyOf(each), (counts.get(keyOf(each)) ?? 0) + 1), new Map<string, number>());

/** `parts`, split around literals, with each of `references` in written order bounded by `extents`. */
function boundedParts(parts: string[], references: WholeReference[], extents: (SheetExtent | null)[]): string {
  const size = commonSizeOf(references, extents);
  const bounded = references.map((reference, index) => boundedOrWritten(reference, extents[index] ?? null, size)).values();
  return parts.map((part, index) => (outsideLiterals(index) ? part.replace(WHOLE_REFERENCE, (whole) => bounded.next().value ?? whole) : part)).join("");
}

/** Whether `formula` writes a whole-column or whole-row reference outside its string literals. */
export const writesWholeReference = (formula: string): boolean =>
  formula.split(LITERAL_PARTS).some((part, index) => outsideLiterals(index) && wholeReferencesIn(part, NO_PASSED_LINES).length > 0);

/**
 * The formula with every whole-column and whole-row reference bounded to the data of the sheets
 * they name, all whole columns to one height and all whole rows to one width. Text inside a string
 * literal (`"A:A"`) is left as written. A reference to a sheet that does not exist is left as
 * written too, so it fails as any reference to that sheet does. One a call passes to a range operator is written out to
 * the whole grid where `lines` permits the formula so bounded.
 */
export function boundWholeReferences(formula: string, extentOf: ExtentOf): string {
  return boundWithPassedLines(formula, extentOf, NO_PASSED_LINES).text;
}

/** A formula with its whole references bounded (`boundWholeReferences`), and the lines it passes (`passedLinesOf`). */
export interface BoundFormula {
  text: string;
  passedLines: ReadonlyMap<string, string>;
}

/** `formula` bounded as `boundWholeReferences` bounds it, and each whole line a call in it passes to a range operator,
 *  where `lines` permits it, as bounded and as written out to the grid. */
export function boundWithPassedLines(formula: string, extentOf: ExtentOf, lines: PassedLines): BoundFormula {
  // Splitting on the literal pattern keeps each literal at an odd index, with "" inside one. A
  // quote that never closes runs to the end, so text after it is never read as a reference.
  const parts = formula.split(LITERAL_PARTS);
  const references = parts.flatMap((part, index) => (outsideLiterals(index) ? wholeReferencesIn(part, lines) : []));
  // Read in the order written, as reading an extent may settle a table spilled into the reference.
  const extents = references.map((reference) => extentFor(reference, extentOf));
  const text = boundedParts(parts, references, extents);
  return { text, passedLines: passesLines(references, text, lines.permits) ? passedLinesOf(references, extents, text) : NO_LINES };
}
