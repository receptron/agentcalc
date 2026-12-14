/**
 * Which lone word may be the first sheet of an unquoted span (`Jan:Mar!A1`). A name may, and so may TRUE or
 * FALSE: before `:` and a `Sheet!` end they name a sheet, as LibreOffice reads `FALSE:Sheet2!D4`. A cell may
 * not (Excel quotes such a sheet name). Pure.
 */

const LOGICAL = /^(?:TRUE|FALSE)$/i;

/** What the operand reader decided a lone word is, and the word as written. */
export interface LoneWord {
  kind: string;
  end: string | null;
  text: string;
}

/** Whether a lone word, read as `kind`, may start a span of sheets. */
export const mayStartSheetSpan = ({ kind, end, text }: LoneWord): boolean => end !== "cell" && (kind === "name" || (kind === "literal" && LOGICAL.test(text)));
