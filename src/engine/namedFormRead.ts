/**
 * A named formula's text as the evaluator reads it before anything is calculated: its sheets in evaluator form, its
 * LAMBDA calls inlined, its function values written and its ISOMITTED arguments answered where they can be.
 */
import { inlineLambdaCalls } from "./nameBinding";
import { calledValuesWritten, functionValueUsesWritten } from "./functionValues";
import { isFunctionValueName } from "./registry";
import { withSheetsWrittenInEvaluatorForm } from "./evaluatorFormReading";
import { withIsOmittedAnswered } from "./isOmittedAnswered";
import type { EvaluatorContext } from "./evaluatorContext";

const lambdaCallsInlined = (text: string): string => (/lambda/i.test(text) ? inlineLambdaCalls(text) : text);

/** `text` with its LAMBDA calls inlined and its function values written as the rules in functionValues.ts read them. */
function withFunctionValuesWritten(text: string): string {
  const inlined = lambdaCallsInlined(text);
  const called = calledValuesWritten(inlined, isFunctionValueName);
  return functionValueUsesWritten(called === inlined ? called : lambdaCallsInlined(called), isFunctionValueName);
}

/** `writtenFormula` read as the evaluator reads a named formula. */
export function namedFormRead(writtenFormula: string, context: EvaluatorContext): string {
  // A LAMBDA called where it is written (`LAMBDA(x, x*2)(3)`) is its body over the arguments.
  const sheetOnce = withSheetsWrittenInEvaluatorForm(writtenFormula, context.currentSheet ?? null);
  // An ISOMITTED argument that can be no omitted parameter is made inert before anything reads ahead in it.
  return withIsOmittedAnswered(withFunctionValuesWritten(sheetOnce));
}
