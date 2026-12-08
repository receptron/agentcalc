/**
 * The sheet and range-chain passes written for Excel's form, run over a formula in the evaluator's form: each reads
 * the formula through evaluatorFormTokens.ts, so a literal's text is never taken for a reference. Pure.
 */

import { evaluatorFormTokens, withEvaluatorLiteralsBlanked } from "./evaluatorFormTokens";
import { withRangeChainsBounded } from "./rangeChainBounds";
import { withSheetedChainsWritten } from "./rangeOperandBrackets";
import { withSheetNamedOnceAtEnds } from "./sheetRangeEnds";

const QUOTE = '"';
const SHEET_MARK = "!";
const RANGE_OPERATOR = ":";

/** `withSheetNamedOnceAtEnds` over text in the evaluator's form: a range naming one sheet at both ends written with
 *  the sheet once, the literals left alone. */
export const withSheetNamedOnceInEvaluatorForm = (text: string): string =>
  text.includes(SHEET_MARK) ? withSheetNamedOnceAtEnds(text, withEvaluatorLiteralsBlanked(text)) : text;

/** The evaluator's own sheet passes over a formula in its form (`withSheetedChainsWritten`, then
 *  `withSheetNamedOnceAtEnds`), its literals left alone; `own` is the formula's sheet, null when unknown. */
export function withSheetsWrittenInEvaluatorForm(formula: string, own: string | null): string {
  if (!formula.includes(SHEET_MARK) || !formula.includes(RANGE_OPERATOR)) return formula;
  return withSheetNamedOnceInEvaluatorForm(withSheetedChainsWritten(formula, own, evaluatorFormTokens(formula)));
}

/** `withRangeChainsBounded` over text in the evaluator's form: each range chain bounded, the literals left alone. */
export function withRangeChainsBoundedInEvaluatorForm(text: string): string {
  const mayChain = text.indexOf(RANGE_OPERATOR) !== text.lastIndexOf(RANGE_OPERATOR);
  return mayChain && text.includes(QUOTE) ? withRangeChainsBounded(text, evaluatorFormTokens(text)) : withRangeChainsBounded(text);
}
