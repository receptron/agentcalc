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
import { sliceRangeEndsWritten } from "./sliceRangeEnds";
import { withSplicedReferencesOnSheets } from "./rangeOperandBrackets";
import { withIntersectionsWritten } from "./referenceIntersections";
import { functionRegistry } from "./registry";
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

/** `formula` with each range end and union member that is a literal slice call written as its reference. */
export const unionMembersWrittenIn = (formula: string, context: EvaluatorContext): string => {
  const reading = memberReading(context);
  return withUnionMembersWritten(withSliceRangeEnds(formula, context, reading), reading);
};

/** `formula` with its slice range ends written as their references, each set on its sheet beside an end on another,
 *  the chains they make bounded and their intersections written, as a range written so is read. */
function withSliceRangeEnds(formula: string, context: EvaluatorContext, reading: MemberReading): string {
  const { text, spliced } = sliceRangeEndsWritten(formula, reading);
  if (spliced.length === 0) return formula;
  const own = context.currentSheet ?? null;
  const bounded = withRangeChainsBoundedInEvaluatorForm(withSplicedReferencesOnSheets(text, spliced, own));
  return own === null ? bounded : withIntersectionsWritten(bounded, own, undefined, (name) => functionRegistry.hasFunction(name));
}

/** `inlined`, its literal unions already written, with its choice ranges and its OFFSET, INDIRECT and other reference
 *  calls replaced by the references they name (a TRIMRANGE's range read kept in `ranges`), and the unions those
 *  references make written as well. */
export function withReferenceCallsResolved(inlined: string, context: EvaluatorContext, ranges: Map<string, FormulaValue>): string {
  const chained = withRangeChainsBoundedInEvaluatorForm(
    resolveReferenceCalls(resolveChoiceRanges(inlined, context), context, calledReferenceOf(context), resolutionRangeRead(context, ranges)),
  );
  return chained === inlined ? inlined : unionMembersWrittenIn(chained, context);
}
