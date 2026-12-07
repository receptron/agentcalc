/**
 * Excel's cap on the length of text: 32767 UTF-16 units, so an astral character such as 😀 counts
 * two. What an answer past the cap becomes depends on what made it, as Excel records it (Mac en-US,
 * Mac ja-JP and Windows ja-JP agree): SUBSTITUTE, REPLACE and REPT refuse it with #VALUE!, CONCAT
 * and TEXTJOIN with #CALC!, and `&` and CONCATENATE cut it to the cap.
 */

import { CALC_ERROR, VALUE_ERROR, type SpreadsheetError } from "./spreadsheet-errors";

/** The longest text a cell holds in Excel, in UTF-16 units. */
export const MAX_TEXT_LENGTH = 32767;

/** What refuses an answer past the cap. */
type Refusing = "SUBSTITUTE" | "REPLACE" | "REPT" | "CONCAT" | "TEXTJOIN";

/** The error each refuses an answer past the cap with. */
export const REFUSED_PAST_CAP: Readonly<Record<Refusing, SpreadsheetError>> = {
  SUBSTITUTE: VALUE_ERROR,
  REPLACE: VALUE_ERROR,
  REPT: VALUE_ERROR,
  CONCAT: CALC_ERROR,
  TEXTJOIN: CALC_ERROR,
};

/** What cuts an answer past the cap. */
type Cutting = "CONCATENATE" | "&";

/** What makes text that may run past the cap: a function, or the `&` operator. */
export type TextProducer = Refusing | Cutting;

const isRefusing = (producer: TextProducer): producer is Refusing => producer in REFUSED_PAST_CAP;

const ENDS_IN_HIGH_SURROGATE = /[\uD800-\uDBFF]$/;

/** `text` cut to the cap, without splitting a character in two: a pair the cut would split is dropped. */
export const cutToTextCap = (text: string): string =>
  text.length <= MAX_TEXT_LENGTH ? text : text.slice(0, MAX_TEXT_LENGTH).replace(ENDS_IN_HIGH_SURROGATE, "");

/** `producer`'s answer `text`: unchanged within the cap; past it cut, or refused with its error. */
export function withinTextCap(producer: TextProducer, text: string): string | SpreadsheetError {
  if (text.length <= MAX_TEXT_LENGTH) return text;
  return isRefusing(producer) ? REFUSED_PAST_CAP[producer] : cutToTextCap(text);
}
