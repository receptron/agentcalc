import { argumentArrayOperands } from "./arrayExpression";
import { countIfCallOverArray } from "./arrayCountIfRange";
import { indexCallOverArray } from "./arrayIndexArea";
import { matchCallOverArray, type LiftedCall } from "./arrayMatchType";
import { failureAsValue } from "./argumentFailure";
import { keepsOperand } from "./computedRangeReads";
import { insideElements } from "./elementCalls";
import type { EvaluatorContext } from "./evaluatorContext";
import { parseFunctionArgs } from "./expressionText";
import { withOneValueHoldsWritten } from "./oneValueHolds";
import { keepsReadAhead, readAheadKey, takeReadAhead } from "./readAheadValues";
import { CALL_NAMES, functionRegistry } from "./registry";
import { sheetNameMatching } from "./sheetNames";
import type { FormulaValue } from "./types";
import { namesOnlyKnownSheets } from "./valueCallRangeEnd";

// Calls taken element by element with an argument every element reads alike written once as calculated.
const OVER_ARRAY_CALLS: Readonly<Record<string, (call: LiftedCall) => string | null>> = {
  MATCH: matchCallOverArray,
  INDEX: indexCallOverArray,
  COUNTIF: countIfCallOverArray,
};

/** A call taken element by element with an argument every element reads alike written as calculated (arrayMatchType.ts,
 *  arrayIndexArea.ts, arrayCountIfRange.ts); null for a call written as it is taken. */
export function overArrayCall(funcName: string, argsStr: string, formula: string, context: EvaluatorContext): string | null {
  const rewritten = OVER_ARRAY_CALLS[funcName.toUpperCase()];
  return rewritten === undefined ? null : rewritten(liftedCall(funcName, argsStr, formula, context));
}

/** An argument's value as a reading ahead already calculated it for this call (readAheadValues.ts), else calculated. */
function readAheadOr(funcName: string, args: string[], context: EvaluatorContext): (text: string) => FormulaValue {
  const calculated = failureAsValue(context.evaluateFormula);
  return (text) => {
    // The argument calculated is the last written so (INDEX's area, MATCH's match type), when two are written alike.
    const at = args.findLastIndex((arg) => arg.trim() === text.trim());
    const taken = takeReadAhead(context.currentCell, readAheadKey(funcName, args, at));
    return taken === undefined ? calculated(text) : taken.value;
  };
}

function liftedCall(funcName: string, argsStr: string, formula: string, context: EvaluatorContext): LiftedCall {
  const onKnownSheets = (text: string): boolean =>
    namesOnlyKnownSheets(text, (sheet) => context.sheetNames !== undefined && sheetNameMatching(context.sheetNames, sheet) !== null);
  return {
    name: funcName,
    args: parseFunctionArgs(argsStr),
    liftsAt: (place) => argumentArrayOperands(formula, CALL_NAMES, [place]).length > 0,
    liftsBeyondHeldValuesAt: (place) => argumentArrayOperands(withOneValueHoldsWritten(formula), CALL_NAMES, [place]).length > 0,
    // Only where a value is kept, so a calculation with none costs no more stack than it did.
    evaluate: keepsReadAhead(context.currentCell) ? readAheadOr(funcName, parseFunctionArgs(argsStr), context) : failureAsValue(context.evaluateFormula),
    writableAsValue: (text) => keepsOperand(text) && onKnownSheets(text),
    onKnownSheets,
    isPublicBuiltIn: (name) => functionRegistry.isBuiltIn(name) && functionRegistry.get(name)?.internal !== true,
    withinElements: insideElements(context.currentCell),
  };
}
