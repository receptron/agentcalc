/**
 * A formula's held arguments (filterOccurrences.ts) written into it: references and calculated results reserved
 * unread in the occurrence store (heldOccurrences.ts), selectors calculated now and written as their values.
 */

import { writtenValue } from "./aggregateCalculated";
import { failureAsValue } from "./argumentFailure";
import type { EvaluatorContext } from "./evaluatorContext";
import { withSpansWritten, type HeldSpan } from "./filterOccurrences";
import type { ReferenceResolver } from "./heldOccurrences";
import { resolvedHeldReference } from "./heldReferenceResolution";
import type { FormulaValue } from "./types";

/** How `withOccurrencesHeld` holds a value it calculated, and a reference unread. */
interface Holders {
  hold: (value: FormulaValue, written?: string) => string;
  reserve: (resolve: ReferenceResolver) => string;
}

/** `formula` with each reference at `spans` held unread, to be resolved as the reference call it is when first read,
 *  each result held uncalculated, to be calculated as written when first read, and each selector there calculated now,
 *  in the order written; a calculated one written as its value. */
export function withOccurrencesHeld(formula: string, spans: readonly HeldSpan[], holders: Holders, context: EvaluatorContext): string {
  const evaluateShaped = failureAsValue(context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? context.evaluateFormula);
  const heldText = (text: string, kind: HeldSpan["kind"]): string => {
    const written = (): string => {
      const value = evaluateShaped(text);
      return writtenValue(value) ?? holders.hold(value, text);
    };
    if (kind === "value") return written();
    return holders.reserve(kind === "reference" ? () => resolvedHeldReference(text, context) : written);
  };
  const kinds = spans.map(({ kind }) => kind);
  return withSpansWritten(formula, spans, (text) => heldText(text, kinds.shift() ?? "reference"));
}
