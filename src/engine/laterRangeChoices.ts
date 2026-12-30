/**
 * The choosing calls other than a catcher (IF, IFS, CHOOSE, SWITCH, LET) written after a position that end a range,
 * outermost first: resolveChoiceRanges decides each such call before the calls written to its left, so a draw in one
 * is taken ahead of a catcher written before it unless that catcher is read ahead first. Pure: reads text only.
 */

import { closingBracket } from "./referenceCalls";
import { besideRangeOperator } from "./rangeOperandValues";
import { matchesStartingNames } from "./nameCharacters";
import type { CallSpan } from "./catcherRangePartner";

const RANGE_CHOICE = /(?<![\w.$])(?:IF|IFS|CHOOSE|SWITCH|LET)\s*\(/gi;

/** The calls IF, IFS, CHOOSE, SWITCH or LET starting after `close` of `blanked` (literals blanked) beside a range
 *  operator, in written order, none inside another found; null where such a call's bracket never closes. */
export function laterRangeChoices(blanked: string, close: number): CallSpan[] | null {
  const found: CallSpan[] = [];
  const starts = matchesStartingNames(blanked, RANGE_CHOICE).filter(({ index = 0 }) => index > close);
  const closed = starts.every((match) => {
    const start = match.index ?? 0;
    if (found.some((span) => start <= span.close)) return true;
    const end = closingBracket(blanked, start + match[0].length - 1);
    if (end >= 0 && besideRangeOperator(blanked, start, end + 1)) found.push({ start, close: end });
    return end >= 0;
  });
  return closed ? found : null;
}
