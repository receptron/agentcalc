// A text with each error literal written as spaces of its width, so a name glued after one (`#N/A/LET(`) is still read.

import { SPREADSHEET_ERRORS } from "./spreadsheet-errors";

const ERROR_LITERAL = new RegExp(SPREADSHEET_ERRORS.map((code) => code.replace(/[/?!]/g, "\\$&")).join("|"), "gi");

/** `text` with each error literal blanked at its width. */
export const errorLiteralsBlanked = (text: string): string => text.replace(ERROR_LITERAL, (code) => " ".repeat(code.length));
