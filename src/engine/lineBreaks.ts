/**
 * A formula's line breaks (what Alt+Enter types in Excel's formula bar) read as the spaces they stand for, as Excel
 * reads them, except inside a text literal ("…") or a quoted sheet name ('…'), where they are characters. Pure.
 */

const LINE_BREAK = /\r\n?|\n/g;
const HAS_LINE_BREAK = /[\r\n]/;

/** Each piece of `formula` between quotes, with whether it is quoted: a doubled quote inside stays in its piece. */
const quotedPieces = (formula: string): RegExpMatchArray[] => [...formula.matchAll(/"(?:[^"]|"")*"?|'(?:[^']|'')*'?|[^"']+/g)];

/** `formula` with every line break outside a text literal or quoted sheet name read as a space. */
export function lineBreaksAsSpaces(formula: string): string {
  if (!HAS_LINE_BREAK.test(formula)) return formula;
  return quotedPieces(formula)
    .map(([piece]) => (piece.startsWith('"') || piece.startsWith("'") ? piece : piece.replace(LINE_BREAK, " ")))
    .join("");
}
