/**
 * ISOMITTED reads its argument's text alone: it is TRUE only where that text is an omitted LAMBDA parameter, which a
 * parameter's binding writes in place of a bare name. Any other argument can never become one, so the call is FALSE
 * before anything reads the formula, and nothing in its argument is calculated, chosen or read as a reference.
 */

import { closingBracket } from "./referenceCalls";
import { parseFunctionArgs } from "./expressionText";
import { blankedLiterals } from "./percentOperator";
import { isNameSpelling } from "./nameCharacters";
import { isOmittedText } from "./lambdaParameters";
import { stripOuterParens } from "./outerParens";

// The call's name, starting a name (not `税ISOMITTED(` or `$ISOMITTED(`), with its bracket right after it.
const ISOMITTED_CALL = /(?<![\p{L}\p{N}_.$])ISOMITTED\(/giu;
const ANSWER = "FALSE";

/** Whether ISOMITTED given `args` answers FALSE whatever its parameters are bound to: one argument, written, that is
 *  neither a name a binding may replace nor the omitted parameter itself. */
export function answersFalseAhead(args: readonly string[]): boolean {
  const [only, ...rest] = args;
  if (only === undefined || rest.length > 0) return false;
  const written = stripOuterParens(only.trim()).trim();
  return written !== "" && !isNameSpelling(written) && !isOmittedText(written);
}

/** `formula` with the ISOMITTED call opening at `open` written as FALSE, when its argument decides that. */
function answeredAt(formula: string, open: number): string {
  const close = closingBracket(blankedLiterals(formula), open);
  if (close === -1) return formula;
  const start = open - "ISOMITTED".length;
  return answersFalseAhead(parseFunctionArgs(formula.slice(open + 1, close))) ? `${formula.slice(0, start)}${ANSWER}${formula.slice(close + 1)}` : formula;
}

/** `formula` with every ISOMITTED call whose argument decides FALSE written as FALSE, the last first. */
export function withIsOmittedAnswered(formula: string): string {
  if (!/ISOMITTED\(/i.test(formula)) return formula;
  const opens = Array.from(blankedLiterals(formula).matchAll(ISOMITTED_CALL), (match) => (match.index ?? 0) + match[0].length - 1);
  return opens.reduceRight(answeredAt, formula);
}
