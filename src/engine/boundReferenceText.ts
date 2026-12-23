/**
 * How a reference bound to a name is written where the name is used. Beside the range operator a reference naming a
 * sheet stays one operand, bracketed: written bare, `x:B2` with x bound to `Sheet2!A1` would read as one range on
 * Sheet2, where Excel joins a cell of Sheet2 to a cell of the formula's sheet and answers #VALUE!. Pure.
 */

import { characterBeforeSpaces } from "./nameCharacters";
import { isSoleReference } from "./spillCandidate";

const RANGE_OPERATOR_FIRST = /^\s*:/;

/** Whether what starts at `start` of `text`, followed by `after`, stands beside the range operator, past spaces. */
export const standsBesideRangeOperator = (text: string, start: number, after: string): boolean =>
  characterBeforeSpaces(text, start) === ":" || RANGE_OPERATOR_FIRST.test(after);

/** `bound`, a name's text, as written in its place: bracketed where it is a reference naming a sheet beside `:`. */
export const boundTextInPlace = (bound: string, besideRange: boolean): string =>
  besideRange && bound.includes("!") && isSoleReference(bound) ? `(${bound})` : bound;
