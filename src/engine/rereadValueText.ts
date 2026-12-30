// Which argument texts, read again, answer what their first reading answered, so that a reading ahead that drew nothing
// may stand for the call's own. Stated as what is permitted: any other text is read again, as before. Pure: which calls
// are permitted is injected.

import { writesOnlyPermittedTokens } from "./permittedTokens";

// A string literal or a joining `&` writes text, which read as a number may be a date in the year the second read sees.
const WRITES_TEXT = /["&]/;

/** Whether `text` is written only of numbers, array constants of numbers, operators, logical words and calls
 *  `isPermittedCall` permits: no reference, name, callback or text, so it reads no cell, clock or workbook function. */
export const readsAgainAlike = (text: string, isPermittedCall: (name: string) => boolean): boolean =>
  !WRITES_TEXT.test(text) && writesOnlyPermittedTokens(text, { call: (name) => isPermittedCall(name.toUpperCase()), localNames: false });
