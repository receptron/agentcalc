/**
 * The bracketed part of an Excel structured reference, read: `[Amount]`, `[@Amount]`, `[#Totals]`, `[[#Headers],[Region]]`,
 * `[[Jan]:[Dec]]`, `[@[Jan]:[Dec]]`. Inside a column name `'` escapes the character after it (`[Q'#1]` is `Q#1`). Pure.
 */

/** A special item: a part of the table by rows. `@` is `#This Row`. */
type TableItem = "#All" | "#Data" | "#Headers" | "#Totals" | "#This Row";

/** The columns a reference names, first to last as written; one column is the same name twice. */
export interface ColumnSpan {
  first: string;
  last: string;
}

/** What a bracketed part names: the rows by its items (none is `#Data`), the columns by its span (null is every column). */
export interface StructuredSpecifier {
  items: TableItem[];
  columns: ColumnSpan | null;
}

/** A specifier read from text, and the index just past its closing bracket. */
export interface ReadSpecifier {
  specifier: StructuredSpecifier;
  end: number;
}

const ITEMS: readonly TableItem[] = ["#All", "#Data", "#Headers", "#Totals", "#This Row"];
// The items Excel lets stand together; any other two are refused.
const ITEM_PAIRS: ReadonlySet<string> = new Set(["#Headers|#Data", "#Data|#Totals"]);
const ESCAPE = "'";

/** The item `text` spells, in any case, or undefined. */
const itemOf = (text: string): TableItem | undefined => ITEMS.find((item) => item.toUpperCase() === text.trim().toUpperCase());

/** The index of the `]` closing the `[` at `open`, nested brackets counted and an escaped character skipped; -1 when none. */
export function closingBracket(text: string, open: number): number {
  const scan = { index: open, depth: 0 };
  while (scan.index < text.length) {
    const char = text[scan.index];
    if (char === ESCAPE) scan.index += 1;
    else if (char === "[") scan.depth += 1;
    else if (char === "]") scan.depth -= 1;
    if (scan.depth === 0) return scan.index;
    scan.index += 1;
  }
  return -1;
}

/** A column name as written, its escapes taken off. */
const unescapedColumn = (written: string): string => written.replace(/'(.)/gsu, "$1");

/** `text` cut at each top-level comma, brackets and escapes respected. */
function topLevelParts(text: string): string[] {
  const parts: string[] = [];
  const scan = { index: 0, start: 0 };
  while (scan.index < text.length) {
    const close = text[scan.index] === "[" ? closingBracket(text, scan.index) : scan.index;
    if (close < 0) return [];
    if (text[scan.index] === ",") {
      parts.push(text.slice(scan.start, scan.index));
      scan.start = scan.index + 1;
    }
    scan.index = close + 1;
  }
  parts.push(text.slice(scan.start));
  return parts.map((part) => part.trim());
}

/** The inside of `[x]`, or null when `part` is not one bracketed group. */
function bracketInside(part: string): string | null {
  return part.startsWith("[") && closingBracket(part, 0) === part.length - 1 ? part.slice(1, -1) : null;
}

/** A column span written `[A]` or `[A]:[B]`, or null. */
function columnSpanOf(part: string): ColumnSpan | null {
  const whole = bracketInside(part);
  if (whole !== null) return whole.startsWith("#") ? null : { first: unescapedColumn(whole), last: unescapedColumn(whole) };
  const firstEnd = part.startsWith("[") ? closingBracket(part, 0) : -1;
  if (firstEnd < 0) return null;
  const rest = part.slice(firstEnd + 1).trim();
  if (!rest.startsWith(":")) return null;
  const first = bracketInside(part.slice(0, firstEnd + 1));
  const last = bracketInside(rest.slice(1).trim());
  if (first === null || last === null || first.startsWith("#") || last.startsWith("#")) return null;
  return { first: unescapedColumn(first), last: unescapedColumn(last) };
}

/** Whether `items` is a combination Excel accepts: none, one, or one of its two pairs in order. */
function isItemCombination(items: readonly TableItem[]): boolean {
  if (items.length <= 1) return true;
  return items.length === 2 && ITEM_PAIRS.has(items.join("|"));
}

/** A list of bracketed parts, `[#Headers],[Region]`: items first, then at most one column span. */
function listSpecifier(inside: string): StructuredSpecifier | null {
  const parts = topLevelParts(inside);
  const items = parts.map((part) => itemOf(bracketInside(part) ?? ""));
  const itemCount = items.findIndex((item) => item === undefined);
  const leading = (itemCount < 0 ? items : items.slice(0, itemCount)).filter((item): item is TableItem => item !== undefined);
  const trailing = parts.slice(leading.length);
  if (trailing.length > 1 || !isItemCombination(leading)) return null;
  const columns = trailing[0] === undefined ? null : columnSpanOf(trailing[0]);
  if (trailing.length === 1 && columns === null) return null;
  return { items: leading, columns };
}

/** What follows `@`: nothing (the whole row), a bare column, or a bracketed column span. */
function thisRowSpecifier(rest: string): StructuredSpecifier | null {
  const written = rest.trim();
  if (written === "") return { items: ["#This Row"], columns: null };
  const columns = written.startsWith("[") ? columnSpanOf(written) : { first: unescapedColumn(written), last: unescapedColumn(written) };
  return columns === null ? null : { items: ["#This Row"], columns };
}

/** The specifier the inside of a structured reference's outer brackets writes, or null when it is not one. */
export function specifierOf(inside: string): StructuredSpecifier | null {
  const written = inside.trim();
  if (written === "") return { items: [], columns: null };
  if (written.startsWith("@")) return thisRowSpecifier(written.slice(1));
  if (written.startsWith("[")) return listSpecifier(written);
  const item = itemOf(written);
  if (item !== undefined) return { items: [item], columns: null };
  if (written.startsWith("#")) return null;
  const column = unescapedColumn(inside);
  return { items: [], columns: { first: column, last: column } };
}

/** The specifier whose `[` is at `open` in `text`, with where it ends, or null when the brackets do not read as one. */
export function readSpecifierAt(text: string, open: number): ReadSpecifier | null {
  const close = closingBracket(text, open);
  if (close < 0) return null;
  const specifier = specifierOf(text.slice(open + 1, close));
  return specifier === null ? null : { specifier, end: close + 1 };
}
