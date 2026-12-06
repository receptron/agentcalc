/**
 * The rows a COUNTIF-style equality criteria could match, found from an index of the range's cells
 * rather than by testing every cell. It answers a superset: the caller still tests each row it names
 * with the criteria's own matcher, so the index decides only which rows are tested.
 *
 * An equality criteria (`"apple"`, `5`, `"=5"`) matches a cell that is not a number when the two
 * texts are equal under the `iu` regular expression flags (simple case folding, code point by code
 * point), and a cell holding a number equal to the criteria's. Two ASCII texts are equal so exactly
 * when they lowercase alike. Any other text is filed by its shape: its length in code points, with
 * every character that no other character folds to or from kept as it is and the rest blanked out.
 * Equal texts have equal shapes, so the shape's bucket holds every match.
 */
import { holdsNumber, parseNumericString } from "./numericCoercion";

/** An equality criteria as its matcher reads it: the text it compares, and its number (NaN for none). */
export interface EqualityCriteria {
  text: string;
  number: number;
}

/** The candidate rows of a range for one equality criteria, ascending; undefined to test every row. */
export interface CriteriaIndex {
  candidates: (criteria: EqualityCriteria) => readonly number[] | undefined;
}

const WILDCARD_OR_ESCAPE = /[*?~]/;
const ASCII_END = 0x80;

/** Code point ranges, first and last, of characters that fold to or from no other character, so a
 *  match holds the same one in its place: ASCII other than letters, and the Japanese, Chinese and
 *  Korean scripts (CJK punctuation, kana, ideographs, hangul, halfwidth katakana).
 *  `test_criteriaIndex.ts` checks this against every code point under the running engine. */
export const CASELESS_RANGES: readonly (readonly [number, number])[] = [
  [0x0000, 0x0040],
  [0x005b, 0x0060],
  [0x007b, 0x007f],
  [0x3000, 0x30ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xac00, 0xd7af],
  [0xff66, 0xff9f],
];

// U+FFFF is not caseless itself, so a text holding it is blanked there as any cased character is.
const BLANKED = String.fromCodePoint(0xffff);

const isAscii = (text: string): boolean => Array.from(text).every((character) => (character.codePointAt(0) ?? ASCII_END) < ASCII_END);

/** Whether a character is one no other character folds to or from. */
export const isCaseless = (character: string): boolean => {
  const codePoint = character.codePointAt(0) ?? -1;
  return CASELESS_RANGES.some(([first, last]) => codePoint >= first && codePoint <= last);
};

/** A text's shape: one character per code point, a caseless one as it is and any other blanked. */
export const textShape = (text: string): string => Array.from(text, (character) => (isCaseless(character) ? character : BLANKED)).join("");

function noteRow<K>(rows: Map<K, number[]>, key: K, row: number): void {
  const existing = rows.get(key);
  if (existing) existing.push(row);
  else rows.set(key, [row]);
}

/** Ascending lists merged into one ascending list without repeats. */
function mergeAscending(lists: readonly (readonly number[])[]): number[] {
  const merged = lists.flat().toSorted((left, right) => left - right);
  return merged.filter((row, position) => position === 0 || merged[position - 1] !== row);
}

// A cell that holds a number reads as it, the text one as its matcher's toNumber reads it.
const numberOf = (cell: string | number): number => (typeof cell === "number" ? cell : (parseNumericString(cell) ?? Number.NaN));

/** The index of `cells`, each a text or a number, in row order. */
export function criteriaIndex(cells: readonly (string | number)[]): CriteriaIndex {
  const asciiRows = new Map<string, number[]>();
  const nonAsciiShapes = new Map<string, number[]>();
  const everyShape = new Map<string, number[]>();
  const numberRows = new Map<number, number[]>();
  cells.forEach((cell, row) => {
    if (holdsNumber(cell)) noteRow(numberRows, numberOf(cell), row);
    if (typeof cell === "number") return;
    const shape = textShape(cell);
    noteRow(everyShape, shape, row);
    if (isAscii(cell)) noteRow(asciiRows, cell.toLowerCase(), row);
    else noteRow(nonAsciiShapes, shape, row);
  });

  const textCandidates = (text: string): readonly number[][] =>
    isAscii(text) ? [asciiRows.get(text.toLowerCase()) ?? [], nonAsciiShapes.get(textShape(text)) ?? []] : [everyShape.get(textShape(text)) ?? []];

  const candidates = ({ text, number }: EqualityCriteria): readonly number[] | undefined => {
    if (WILDCARD_OR_ESCAPE.test(text)) return undefined;
    const byNumber = Number.isNaN(number) ? [] : (numberRows.get(number) ?? []);
    return mergeAscending([...textCandidates(text), byNumber]);
  };
  return { candidates };
}
