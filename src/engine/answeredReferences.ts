/**
 * The reference a choosing call, a LET or a lookup answers, read where a formula reads that reference
 * rather than its value.
 */
import { outcomeOf, tableOutcomeOf } from "./operandOutcomes";
import { functionRegistry, answersChosenArgument, answersTable } from "./registry";
import type { FormulaValue } from "./types";
import { type ArrayOperand } from "./arrayExpression";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { stripOuterParens } from "./outerParens";
import { isSpreadsheetErrorValue, spreadsheetError } from "./spreadsheet-errors";
import { DEFERRED_CALL } from "./boundNames";
import { callParts, letWrittenInPlace } from "./unionCalls";
import type { ReferenceOf } from "./referenceOf";
import { alikeReferenceOf, referenceNamedBy } from "./functions/chosenArgument";
import { blankChosen, letEvaluatesAlike, soleCell } from "./blankChoice";
import { mayNameReference, namesMissingSheet } from "./rangeArguments";
import { type BlankAnswer } from "./arrayEvaluation";
import type { EvaluatorContext } from "./evaluatorContext";
import { withoutGroupingBrackets } from "./bracketedReference";
import { takesArgumentCount } from "./functionArity";
import { isFormulaError } from "./formulaError";
import type { PassingReader } from "./passedReference";
import { withSplicedReferencesOnSheets, type TextSpan } from "./rangeOperandBrackets";

/** The empty cell the choosing call `text` answers, as its reference, or null (blankChoice.ts). */
function blankChosenBy(text: string, context: EvaluatorContext): string | null {
  const isCellEmpty = context.isCellEmpty;
  if (!isCellEmpty) return null;
  const cell = blankChosen(text, {
    evaluate: (part) => outcomeOf(part, context),
    isCellEmpty,
    isBuiltIn: (name) => functionRegistry.isBuiltIn(name),
    mayAnswerTable: answersTable,
    referenceOf: boundReferenceOf(context),
  });
  // The call's own checks (its argument count) still decide: one that fails answers its error. Evaluating
  // it reads nothing new, as its deciding arguments answer alike and the cell it chooses is a reference.
  return cell !== null && !isSpreadsheetErrorValue(outcomeOf(text, context)) ? cell : null;
}

// What a value a LET binds is written as while only the reference its calculation answers is looked for.
const STAND_IN = (): FormulaValue => 0;

/** The reference a call a LET binds answers (`INDEX(A1:A5,3)` → `A3`), as LET's handler binds it. */
const boundReferenceOf = (context: EvaluatorContext): ReferenceOf => alikeReferenceOf({ ...context, functionName: "LET" });

/** The reference a call answers where a formula reads the reference itself (OFFSET's), followed as ISREF follows it. */
const calledReferenceOf =
  (context: EvaluatorContext): ReferenceOf =>
  (text) =>
    referenceNamedBy(text, { ...context, functionName: "OFFSET" });

/** The range the LET call `text` answers, through LETs nested in its calculation, its values written in
 *  by `evaluate` and its calls answering a reference by `referenceOf`; or null. */
function letRange(text: string, evaluate: (text: string) => FormulaValue, referenceOf?: ReferenceOf): string | null {
  const written = letWrittenInPlace(text, evaluate, { mayAnswerTable: answersTable, referenceOf });
  if (written === null) return null;
  const inner = stripOuterParens(written);
  return isSoleRangeReference(inner) ? inner : letRange(inner, evaluate, referenceOf);
}

/** The range the LET call `text` answers, written in place (`LET(x,A1:C1,x)` → `A1:C1`), or null. Its
 *  values are evaluated only when the calculation, written with stand-ins for them, is a range. */
function letRangeBy(text: string, context: EvaluatorContext): string | null {
  const call = callParts(text);
  if (call?.name !== "LET" || !letEvaluatesAlike(text, call.args, (name) => functionRegistry.isBuiltIn(name))) return null;
  const referenceOf = boundReferenceOf(context);
  return letRange(text, STAND_IN, referenceOf) === null ? null : letRange(text, (part) => outcomeOf(part, context), referenceOf);
}

/** What `text` answers with its shape kept (a table of one cell stays a table), any failure as its error
 *  value, as `tableOutcomeOf` reads one. */
function shapeKeptOutcomeOf(text: string, context: EvaluatorContext): FormulaValue {
  if (!context.evaluateTable) return tableOutcomeOf(text, context);
  try {
    return context.evaluateTable(text);
  } catch (failure) {
    return isFormulaError(failure) ? spreadsheetError(failure.display) : spreadsheetError("#ERROR!");
  }
}

/** Whether LET takes `count` arguments, as it is registered. */
function takesLetArguments(count: number): boolean {
  const definition = functionRegistry.get("LET");
  return definition !== undefined && takesArgumentCount(definition, count);
}

/** How an IFERROR, IFNA or LET beside a range operator is read in `context` (passedReference.ts). */
const passingReader = (context: EvaluatorContext): PassingReader => ({
  evaluateKeepingTables: (text) => shapeKeptOutcomeOf(text, context),
  takesLetArguments,
  namesMissingSheet: (text) => namesMissingSheet(text, context.sheetNames),
});

// Calls answering a reference they pick or name. OFFSET and INDIRECT reach here only in a formula resolved
// piece by piece (referenceCalls.ts), where they still hand over the reference rather than its values.
const LOOKUP_CALL = /^(?:INDEX|XLOOKUP|OFFSET|INDIRECT)\s*\(/i;
// The functions answering a reference they pick or choose (blankChoice.ts).
const REFERENCE_ANSWERING: ReadonlySet<string> = new Set(["INDEX", "XLOOKUP", "IF", "IFS", "CHOOSE", "SWITCH", "IFERROR", "IFNA"]);

/** For a function answering a reference, taken element by element, whether an element answers a reference
 *  to a blank cell, which stays a blank element (`COUNT(XLOOKUP(SEQUENCE(3),D1:D3,E1:E3))` skips it); none
 *  for any other function. */
function blankAnswerFor(name: string, context: EvaluatorContext): BlankAnswer | undefined {
  const isCellEmpty = context.isCellEmpty;
  if (!REFERENCE_ANSWERING.has(name) || !isCellEmpty) return undefined;
  return (element) => {
    const reference = chosenReferenceBy(element, context);
    return reference !== null && soleCell(reference) !== null && isCellEmpty(reference);
  };
}

/** The cell or range a choosing call or LET answers (`COUNTA(IF(TRUE,A1:A3))` reads A1:A3),
 *  as #493 follows it for ROW and ISREF; null for any other text, a union and an error. */
function chosenReferenceBy(text: string, context: EvaluatorContext): string | null {
  const call = callParts(text);
  if (call === null ? !LOOKUP_CALL.test(text.trim()) : !call.args.some(mayNameReference)) return null;
  const reference = boundReferenceOf(context)(text);
  return reference !== null && isSoleReference(reference) ? reference : null;
}

/** The reference the call `text` answers that reads otherwise than its value: an empty cell a choosing
 *  call, a LET or an INDEX call answers, or a cell or range a choosing call or LET answers; null for
 *  anything else. */
const referenceAnsweredBy = (text: string, context: EvaluatorContext): string | null =>
  blankChosenBy(text, context) ?? letRangeBy(text, context) ?? chosenReferenceBy(text, context);

/** `formula` with each call among its array operands that answers such a reference (`LET(x,D1,x)&"!"`)
 *  written as the reference, read as it is, on its own sheet where it stands in a range chain holding a reference
 *  written on a sheet; a call that is the whole formula stays, as a cell showing it shows 0 for an empty cell. */
function referencedOperands(formula: string, operands: ArrayOperand[], context: EvaluatorContext): string {
  const { pieces, spliced, from } = operands.reduce<Splicing>(
    (splicing, { kind, start, end }) => {
      const whole = start === 0 && end === formula.length;
      const reference = kind !== "call" || whole ? null : referenceAnsweredBy(formula.slice(start, end), context);
      return reference === null ? splicing : withSplice(splicing, formula.slice(splicing.from, start), reference, end);
    },
    { pieces: [], spliced: [], from: 0, length: 0 },
  );
  const text = [...pieces, formula.slice(from)].join("");
  return withSplicedReferencesOnSheets(text, spliced, context.currentSheet ?? null);
}

/** The text written so far, the spans of the references in it, where the formula is read up to and the written length. */
interface Splicing {
  readonly pieces: readonly string[];
  readonly spliced: readonly TextSpan[];
  readonly from: number;
  readonly length: number;
}

const withSplice = ({ pieces, spliced, length }: Splicing, between: string, reference: string, end: number): Splicing => {
  const start = length + between.length;
  return {
    pieces: [...pieces, between, reference],
    spliced: [...spliced, { start, end: start + reference.length }],
    from: end,
    length: start + reference.length,
  };
};

// These evaluate an argument only when they need it, so one is never evaluated ahead for them.
const READS_ARGUMENTS_WHEN_NEEDED = new Set(["LET", "LAMBDA", DEFERRED_CALL]);

/** A function's arguments, a choosing call that answers a reference handed over as that reference, as
 *  Excel hands it (`LEN(IF(TRUE,D1))` reads D1 as written, `COUNTIF(IF(TRUE,A1),">0")` reads A1). */
function argumentsAsReferences(name: string, args: string[], context: EvaluatorContext): string[] {
  if (answersChosenArgument(name) || READS_ARGUMENTS_WHEN_NEEDED.has(name)) return args;
  return args.map(withoutGroupingBrackets).map((arg) => referenceAnsweredBy(arg, context) ?? arg);
}

export { argumentsAsReferences, blankAnswerFor, blankChosenBy, boundReferenceOf, calledReferenceOf, passingReader, referencedOperands };
