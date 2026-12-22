/**
 * How a failed bracket group is written in the text read after it: the reads past a failed group must stop where the
 * same formula without the brackets stops. A read of a reference to a missing sheet throws, and it throws in one of two
 * places: a lone comparison side throws in the blank checks, before any value is read; elsewhere it throws when
 * substitution reaches it, right to left. Pure.
 */

import { findCellRefs } from "./expressionText";
import { loneReference } from "./operandOutcomes";
import { splitTopLevelComparisons } from "./textComparison";

/** The failed group whose text is `inner`, between `before` and `after`, as the reads past it see it: a missing-sheet
 *  reference it names, alone where the bare spelling has it as a lone comparison side and inside an operand
 *  otherwise; 0 when it names none. */
export function failedGroupForReads(before: string, inner: string, after: string, isMissing: (ref: string) => boolean): string {
  const missing = findCellRefs(inner)
    .map(({ ref }) => ref)
    .filter(isMissing);
  const [last] = missing.toReversed();
  if (last === undefined) return "0";
  const sides = splitTopLevelComparisons(before + inner + after)?.operands ?? [];
  const loneSide = sides.map(loneReference).find((ref) => ref !== null && missing.includes(ref));
  return loneSide ?? `${last}*1`;
}
