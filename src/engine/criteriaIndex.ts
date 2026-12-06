/**
 * The rows a COUNTIF-style equality criteria could match, found from an index of the range's cells
 * rather than by testing every cell. It answers a superset: the caller still tests each row it names
 * with the criteria's own matcher, so the index decides only which rows are tested.
 *
 * An equality criteria (`"apple"`, `5`, `"=5"`) matches a cell that is not a number when the two
 * texts are equal as compareText compares them, and a cell holding a number equal to the
 * criteria's. Texts are filed by collationIdentity, which two texts share exactly then.
 */
import { holdsNumber, parseNumericString } from "./numericCoercion";
import { collationIdentity } from "./textCollation";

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
  const textRows = new Map<string, number[]>();
  const numberRows = new Map<number, number[]>();
  cells.forEach((cell, row) => {
    if (holdsNumber(cell)) noteRow(numberRows, numberOf(cell), row);
    if (typeof cell !== "number") noteRow(textRows, collationIdentity(cell), row);
  });

  const candidates = ({ text, number }: EqualityCriteria): readonly number[] | undefined => {
    if (WILDCARD_OR_ESCAPE.test(text)) return undefined;
    const byNumber = Number.isNaN(number) ? [] : (numberRows.get(number) ?? []);
    return mergeAscending([textRows.get(collationIdentity(text)) ?? [], byNumber]);
  };
  return { candidates };
}
