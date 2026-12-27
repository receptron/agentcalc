/**
 * A formula with its unions' member calls written as their references (unionSliceMembers.ts), each member read as
 * `LET` binds it, off the formula's own cell.
 */
import { boundReferenceOf } from "./answeredReferences";
import type { EvaluatorContext } from "./evaluatorContext";
import { reachesOwnCell } from "./ownCellReach";
import { namesMissingSheet } from "./rangeArguments";
import { withUnionMembersWritten, type MemberReading } from "./unionSliceMembers";

/** How a union's member call is written as its reference in `context`. */
const memberReading = (context: EvaluatorContext): MemberReading => ({
  // A member on a sheet the workbook lacks keeps its error, as the call alone answers it.
  referenceOf: (call) => {
    const reference = boundReferenceOf(context)(call);
    return reference === null || namesMissingSheet(reference, context.sheetNames) ? null : reference;
  },
  reachesOwnCell: (reference) => reachesOwnCell(reference, { cell: context.currentCell, sheet: context.currentSheet }),
});

/** `formula` with each union holding a literal member call written with its members' references. */
export const unionMembersWrittenIn = (formula: string, context: EvaluatorContext): string => withUnionMembersWritten(formula, memberReading(context));
