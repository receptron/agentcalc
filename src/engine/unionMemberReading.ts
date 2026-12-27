/**
 * A formula with its reference calls resolved and its unions' member calls written as their references
 * (unionSliceMembers.ts), each member read as `LET` binds it, off the formula's own cell.
 */
import { boundReferenceOf, calledReferenceOf } from "./answeredReferences";
import { resolutionRangeRead } from "./argumentReadAhead";
import { resolveChoiceRanges } from "./choiceRanges";
import { withRangeChainsBoundedInEvaluatorForm } from "./evaluatorFormReading";
import { resolveReferenceCalls } from "./referenceCalls";
import type { FormulaValue } from "./types";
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

/** `inlined` with its choice ranges and its OFFSET, INDIRECT and other reference calls replaced by the references they
 *  name (a TRIMRANGE's range read kept in `ranges`), its unions written before those calls take them and again after;
 *  and the form the readings that look back at the written formula compare with it: `inlined` itself where only its
 *  unions were written, since writing them reads and draws nothing. */
export function withReferenceCallsResolved(
  inlined: string,
  context: EvaluatorContext,
  ranges: Map<string, FormulaValue>,
): { resolved: string; comparedForm: string } {
  const unions = unionMembersWrittenIn(inlined, context);
  const chained = withRangeChainsBoundedInEvaluatorForm(
    resolveReferenceCalls(resolveChoiceRanges(unions, context), context, calledReferenceOf(context), resolutionRangeRead(context, ranges)),
  );
  const resolved = unionMembersWrittenIn(chained, context);
  return { resolved, comparedForm: chained === unions ? inlined : resolved };
}
