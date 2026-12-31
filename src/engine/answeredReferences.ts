/**
 * The reference a choosing call, a LET or a lookup answers, read where a formula reads that reference
 * rather than its value.
 */
import { outcomeOf, tableOutcomeOf } from "./operandOutcomes";
import { functionRegistry, answersChosenArgument, answersTable, argumentsAsRead, isPublicBuiltIn, liftedOperands, type FunctionContext } from "./registry";
import type { FormulaValue } from "./types";
import { type ArrayOperand } from "./arrayExpression";
import { isSoleRangeReference, isSoleReference } from "./spillCandidate";
import { stripOuterParens } from "./outerParens";
import { keepsOperand } from "./computedRangeReads";
import { isSpreadsheetErrorValue, spreadsheetError } from "./spreadsheet-errors";
import { DEFERRED_CALL } from "./boundNames";
import { handedForCall, handedForPick } from "./handedArgumentsKept";
import { callParts, letWrittenInPlace } from "./unionCalls";
import type { ReferenceOf } from "./referenceOf";
import { alikeReferenceOf, cellFormulaAnswersAlike, referenceNamedBy } from "./functions/chosenArgument";
import { blankChosen, letEvaluatesAlike, soleCell } from "./blankChoice";
import { mayNameReference, namesMissingSheet } from "./rangeArguments";
import { type BlankAnswer } from "./arrayEvaluation";
import type { EvaluatorContext } from "./evaluatorContext";
import { withoutGroupingBrackets } from "./bracketedReference";
import { takesArgumentCount } from "./functionArity";
import { takesOwnCount } from "./heldDecisions";
import { isFormulaError } from "./formulaError";
import type { PassingReader } from "./passedReference";
import { withSplicedReferencesOnSheets, type TextSpan } from "./rangeOperandBrackets";
import { parseFunctionArgs } from "./expressionText";
import { slicesWrittenRange } from "./ownCellReach";
import { namesHandedAlone, readsArgumentWhenNeeded } from "./pieceByPieceCalls";
import { SAMPLERS } from "./streamSeedSlot";
import { answersAlikeReadAhead, ownFormula } from "./referenceCalls";
import { widenedLine, writesWholeReference } from "./wholeReferences";
import { catchesUntold as cellCatchesUntold } from "./untoldCatchScope";
import { blankedLiterals } from "./percentOperator";
import { answersAnew } from "./answersAlike";
import { isHeldValueCall } from "./functions/let-lambda";
import { isCellArray } from "./cellArray";
import { isElementwise } from "./elementwiseFunctions";
import { liftedOnce } from "./liftedOnce";
import { answersValueByGrammar } from "./valueGrammar";
import { writesOccurrence } from "./heldOccurrences";
import { mayWriteLetInPlace } from "./writtenLetEnd";
import { isPlainLiteral } from "./drawnChoiceDecider";

/** The empty cell the choosing call `text` answers, as its reference, or null (blankChoice.ts); where `catchesUntold`,
 *  `untoldCaught` as there for a call answering alike again, where the cell catches (untoldCatchScope.ts). */
function blankChosenBy(text: string, context: EvaluatorContext, referenceOf: ReferenceOf = boundReferenceOf(context), catchesUntold = false): string | null {
  const isCellEmpty = context.isCellEmpty;
  if (!isCellEmpty) return null;
  const alike = answersAlikeAgain(text);
  const cell = blankChosen(text, {
    evaluate: (part) => outcomeOf(part, context),
    isCellEmpty,
    // A call that may answer anew when evaluated again could decide otherwise once a sketched cell turns out filled.
    mayBeCellEmpty: alike ? context.mayBeCellEmpty : undefined,
    isBuiltIn: (name) => functionRegistry.isBuiltIn(name),
    mayAnswerTable: answersTable,
    referenceOf,
    untoldCaught: catchesUntold && alike && cellCatchesUntold(),
  });
  // The call's own checks (its argument count) still decide: one that fails answers its error. Evaluating
  // it reads nothing new, as its deciding arguments answer alike and the cell it chooses is a reference.
  return cell !== null && !isSpreadsheetErrorValue(outcomeOf(text, context)) ? cell : null;
}

/** Whether `text` answers alike when evaluated again: it draws nothing itself, hands no draw, clock, workbook function
 *  or sampler to a helper by name. */
const answersAlikeAgain = (text: string): boolean => {
  const blanked = blankedLiterals(text);
  return answersAlikeReadAhead(text, blanked) && !namesHandedAlone(blanked).some((name) => SAMPLERS.has(name.toUpperCase()));
};

// What a value a LET binds is written as while only the reference its calculation answers is looked for.
const STAND_IN = (): FormulaValue => 0;

/** The reference a call a LET binds answers (`INDEX(A1:A5,3)` → `A3`), as LET's handler binds it. */
const boundReferenceOf = (context: EvaluatorContext): ReferenceOf => alikeReferenceOf({ ...handingArguments(context), functionName: "LET" });

/** `context` handing a picking call's arguments to its pick as the evaluator hands them to its handler (`pickedArguments`),
 *  and a place read only when needed once the pick reads it (`pickedWhenNeeded`). */
const handingArguments = (context: EvaluatorContext): EvaluatorContext & Pick<FunctionContext, "argumentsAsHanded" | "pickedArgumentWhenNeeded"> => ({
  ...context,
  argumentsAsHanded: (name, args) => pickedArguments(name, args, context),
  pickedArgumentWhenNeeded: (name, args, place) => pickedWhenNeeded(name, args, place, context),
});

/** A picking call's arguments read as its handler is given them (empty places, a trailing empty one), each handed as the
 *  evaluator hands it and kept for the call; a place read only when needed is handed only where it answers alike again,
 *  as a draw there is the call's to take in its turn, and stays as written for `pickedWhenNeeded` where `handedWhenNeeded`. */
function pickedArguments(name: string, written: string[], context: EvaluatorContext): string[] {
  const args = argumentsAsRead(name, written);
  return handedEach(name, args, context, (place, hand) => {
    if (handedWhenNeeded(name, place, args)) return null;
    return readsArgumentWhenNeeded(name, place) && !answersAlikeAgain(hand.arg) ? null : keptBy(handedForPick, hand);
  });
}

/** The argument at `place`, one the picking call reads only when needed, handed once the pick reads it: where it answers
 *  alike again as the evaluator hands it and kept for the call, as `pickedArguments` hands the other places; else as
 *  written, as a draw there is the call's to take in its turn. */
function pickedWhenNeeded(name: string, written: string[], place: number, context: EvaluatorContext): string {
  const args = argumentsAsRead(name, written);
  const given = args[place] ?? "";
  if (handsAsWritten(name)) return given;
  const handing = handingsOf(name, args, context)(place, given);
  return answersAlikeAgain(handing.arg) ? handedForPick(handing.key(), handing.hand) : given;
}

/** A call's arguments as handed to its handler, a picking call's each taking the handing a pick of the same call made in
 *  this evaluation; one the call reads only when needed that answers alike again stays as written, for `calledWhenNeeded`. */
function callArgumentsAsReferences(name: string, args: string[], context: EvaluatorContext): string[] {
  const handing = handedAsCalled(name);
  return handedEach(name, args, context, (place, hand) => (handedWhenNeeded(name, place, args) ? null : handing(hand)));
}

/** The argument at a place the call `name(args)` reads only when needed, as `callArgumentsAsReferences` would have handed
 *  it, handed once the call reads it; `given`, what the handler was given there, for any other place. */
function calledWhenNeeded(name: string, args: string[], context: EvaluatorContext): (place: number, given: string) => string {
  const handingOf = handingsOf(name, args, context);
  const handing = handedAsCalled(name);
  return (place, given) => {
    const written = args[place];
    if (written === undefined || handsAsWritten(name) || !handedWhenNeeded(name, place, args)) return given;
    return handing(handingOf(place, written));
  };
}

/** How the call `name` is handed an argument: a picking call's taking the handing a pick of it made. */
function handedAsCalled(name: string): (hand: ArgumentHanding) => string {
  const picks = functionRegistry.get(name)?.chosenArgument !== undefined;
  return (hand) => (picks ? keptBy(handedForCall, hand) : hand.hand());
}

/** Whether the argument at `place` of the call `name(args)`, a place the call reads only when needed, is handed only once
 *  the call reads it, as handing it calculates what the call may never read (a decider reading its own cell). Permitted
 *  only where it answers alike again and every other argument is left out, a sole reference or a plain literal: then
 *  nothing else in the call draws, and the evaluator's reads of the other arguments (kept tables, drawn keys) cannot
 *  meet its text. Any other call is handed as before, though some would be safe, on purpose. */
const handedWhenNeeded = (name: string, place: number, args: readonly string[]): boolean =>
  readsArgumentWhenNeeded(name, place) &&
  answersAlikeAgain(withoutGroupingBrackets(args[place] ?? "")) &&
  args.every((arg, at) => at === place || isPlainBeside(arg));

/** Whether `arg` is left out, a sole reference or an unsigned number, text or logical literal. */
const isPlainBeside = (arg: string): boolean => arg.trim() === "" || isSoleReference(arg.trim()) || isPlainLiteral(arg);

interface ArgumentHanding {
  /** Built only when the handing is kept, so a call no pick reads costs nothing more. */
  key: () => string;
  arg: string;
  hand: () => string;
}

/** `hand`'s answer through `keep` where the argument answers alike again; any other argument handed anew. */
const keptBy = (keep: (key: string, hand: () => string) => string, { key, arg, hand }: ArgumentHanding): string =>
  answersAlikeAgain(arg) ? keep(key(), hand) : hand();

/** Whether the evaluator hands the call `name` its arguments as written. */
const handsAsWritten = (name: string): boolean => answersChosenArgument(name) || READS_ARGUMENTS_WHEN_NEEDED.has(name);

/** `args` as the evaluator hands them, each through `handing` (null leaves the argument as written). */
function handedEach(name: string, args: string[], context: EvaluatorContext, handing: (place: number, hand: ArgumentHanding) => string | null): string[] {
  if (handsAsWritten(name)) return args;
  const handingOf = handingsOf(name, args, context);
  return args.map((written, place) => handing(place, handingOf(place, written)) ?? written);
}

/** Each argument of the call `name(args)` as the evaluator hands it, keyed by the whole call and its place. */
function handingsOf(name: string, args: string[], context: EvaluatorContext): (place: number, written: string) => ArgumentHanding {
  const call = { key: "" };
  const callKey = (): string =>
    (call.key ||= [context.currentSheet ?? "", context.currentCell?.row ?? "", context.currentCell?.col ?? "", name, ...args].join(KEY_SEPARATOR));
  return (place, written) => {
    const arg = withoutGroupingBrackets(written);
    return { key: () => `${callKey()}${KEY_SEPARATOR}${place}`, arg, hand: () => handedArgument(name, place, arg, context) };
  };
}

// No formula text holds this character, so the parts of a key never run together.
const KEY_SEPARATOR = "\u0000";

/** The reference a call answers where a formula reads the reference itself (OFFSET's), followed as ISREF follows it. */
const calledReferenceOf =
  (context: EvaluatorContext): ReferenceOf =>
  (text) =>
    referenceNamedBy(text, { ...handingArguments(context), functionName: "OFFSET" });

/** How a LET's answer is looked for: its values written in by `evaluate`, its calls answering a reference by
 *  `referenceOf`, and the written answer it accepts. */
interface LetReading {
  evaluate: (text: string) => FormulaValue;
  referenceOf: ReferenceOf;
  accepts: (text: string) => boolean;
}

/** The reference `reading` accepts that the LET call `text` answers, through LETs nested in its calculation; or null. */
function letAnswer(text: string, reading: LetReading): string | null {
  const written = letWrittenInPlace(text, reading.evaluate, { mayAnswerTable: answersTable, referenceOf: reading.referenceOf });
  if (written === null) return null;
  const inner = stripOuterParens(written);
  return reading.accepts(inner) ? inner : letAnswer(inner, reading);
}

const isSoleCellReference = (text: string): boolean => isSoleReference(text) && !isSoleRangeReference(text);

/** Whether `text` is a LET call whose bound values evaluate alike wherever they are written in. */
function isLetEvaluatingAlike(text: string): boolean {
  const call = callParts(text);
  return call?.name === "LET" && letEvaluatesAlike(text, call.args, (name) => functionRegistry.isBuiltIn(name));
}

/** The range the LET call `text` answers, written in place (`LET(x,A1:C1,x)` → `A1:C1`), or null. Its
 *  values are evaluated only when the calculation, written with stand-ins for them, is a range. */
function letRangeBy(text: string, context: EvaluatorContext): string | null {
  if (!isLetEvaluatingAlike(text)) return null;
  const referenceOf = boundReferenceOf(context);
  if (letAnswer(text, { evaluate: STAND_IN, referenceOf, accepts: isSoleRangeReference }) === null) return null;
  return letAnswer(text, { evaluate: (part) => outcomeOf(part, context), referenceOf, accepts: isSoleRangeReference });
}

/** The one cell the LET call `text` answers with its values evaluated in place, where writtenLetEnd.ts permits it;
 *  calculating such a LET again changes nothing, so no stand-in sketch has to decide first. */
function decidedLetReference(text: string, context: EvaluatorContext): string | null {
  if (!isLetEvaluatingAlike(text) || !mayWriteLetInPlace(text, (name) => functionRegistry.hasFunction(name))) return null;
  return letAnswer(text, { evaluate: (part) => outcomeOf(part, context), referenceOf: boundReferenceOf(context), accepts: isSoleCellReference });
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
export function takesLetArguments(count: number): boolean {
  const definition = functionRegistry.get("LET");
  return definition !== undefined && takesArgumentCount(definition, count);
}

/** Whether the choosing function `name` takes `count` arguments, as it is registered and as IFS takes them in pairs. */
function takesChoiceArguments(name: string, count: number): boolean {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesArgumentCount(definition, count) && takesOwnCount(name, count);
}

/** How an IFERROR, IFNA or LET beside a range operator is read in `context` (passedReference.ts). */
const passingReader = (
  context: EvaluatorContext,
  ahead: { anew: boolean; value: boolean; picks: boolean; lets: boolean; errors: boolean; decidedErrors: boolean },
  holdsWrittenValues: (text: string) => boolean,
): PassingReader => ({
  evaluateKeepingTables: (text) => shapeKeptOutcomeOf(text, context),
  takesLetArguments,
  namesMissingSheet: (text) => namesMissingSheet(text, context.sheetNames),
  letReference: (text) => (ahead.lets ? decidedLetReference(text, context) : null),
  passesErrors: ahead.errors,
  passesDecidedErrors: ahead.decidedErrors,
  answersAlike: (text) => answersAlikeReadAhead(text, blankedLiterals(text)),
  answersValue: (text) => answersValueByGrammar(text, isPublicBuiltIn),
  readsAnewAhead: ahead.anew,
  readsValueAhead: ahead.value,
  readsPicksAhead: ahead.picks,
  takesChoiceArguments,
  liftsOverTable: (text, heldValuesAside) =>
    liftedOnce(callParts(text)?.name ?? "", text).some((operand) => !heldValuesAside || !holdsOneValue(operand, context)),
  holdsWrittenValues,
  widened: (reference, call) => widenedLine(context.passedLines, reference, call),
  passesPlainLetsUnread: ahead.lets && !writesWholeReference(ownFormula(context)) && cellFormulaAnswersAlike(context),
});

/** Whether `operand` is a LET name's held value that is one value, or an elementwise call lifting only such values,
 *  which a lift over it keeps one value. */
const holdsOneValue = ({ kind, text }: ArrayOperand, context: EvaluatorContext): boolean => {
  if (isHeldValueCall(text)) return !isCellArray(shapeKeptOutcomeOf(text, context));
  return kind === "call" && liftsOnlyHeldValues(text, context);
};

/** Whether the call operand `call` is elementwise and its every lifted operand holds one value (`SQRT(-d)`, d one value). */
function liftsOnlyHeldValues(call: string, context: EvaluatorContext): boolean {
  const name = call.slice(0, call.indexOf("(")).trim();
  return isElementwise(name) && liftedOperands(name, call).every((operand) => holdsOneValue(operand, context));
}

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
function chosenReferenceBy(text: string, context: EvaluatorContext, referenceOf: ReferenceOf = boundReferenceOf(context)): string | null {
  const call = callParts(text);
  if (call === null ? !LOOKUP_CALL.test(text.trim()) : !call.args.some(mayNameReference)) return null;
  const reference = referenceOf(text);
  return reference === null || !isSoleReference(reference) ? null : reference;
}

/** `referenceOf` finding the reference of a text that answers alike when calculated again only once; any other text,
 *  one handing a draw or a workbook function to a helper by name included, is found each time as before. */
function foundOnce(referenceOf: ReferenceOf): ReferenceOf {
  const found = new Map<string, string | null>();
  return (text) => {
    if (!answersAlikeReadAhead(text, blankedLiterals(text))) return referenceOf(text);
    if (!found.has(text)) found.set(text, referenceOf(text));
    return found.get(text) ?? null;
  };
}

/** The reference a TAKE or DROP call keeps (`SLOPE(TAKE(A1:A4,4),…)` reads A1:A4), when `slicesWrittenRange` lets
 *  it be handed over; null for anything else. */
function slicedReferenceBy(text: string, context: EvaluatorContext): string | null {
  if (!slicesWrittenRange(text, { cell: context.currentCell, sheet: context.currentSheet })) return null;
  const reference = boundReferenceOf(context)(text);
  return reference === null || !isSoleReference(reference) ? null : reference;
}

/** The reference the call `text` answers that reads otherwise than its value: an empty cell a choosing
 *  call, a LET or an INDEX call answers, or a cell or range a choosing call or LET answers; null for
 *  anything else. Both probes share one `foundOnce` finder; an argument's IFERROR catches a missing sheet (`blankChosenBy`). */
function referenceAnsweredBy(text: string, context: EvaluatorContext, catchesUntold = false): string | null {
  const referenceOf = foundOnce(boundReferenceOf(context));
  return blankChosenBy(text, context, referenceOf, catchesUntold) ?? letRangeBy(text, context) ?? chosenReferenceBy(text, context, referenceOf);
}

/** `formula` with each call among its array operands that answers such a reference (`LET(x,D1,x)&"!"`)
 *  written as the reference, read as it is, on its own sheet where a bare written end beside it in its range chain would
 *  take another (`withSplicedReferencesOnSheets`); a call that is the whole formula stays, as a cell showing it shows 0
 *  for an empty cell. */
function referencedOperands(formula: string, operands: ArrayOperand[], context: EvaluatorContext): string {
  // A union's areas are told apart before its operands are read, so a slice in one stays as written there.
  const inList = writesList(formula);
  // Probed right to left, as each probe may call a workbook function whose answers follow the order of calls; a held
  // reference (heldOccurrences.ts) is resolved by its probe, so a formula holding one is probed in the order written.
  const probed = writesOccurrence(formula) ? operands : operands.toReversed();
  const answered = probed.flatMap(({ kind, start, end }) => {
    const whole = start === 0 && end === formula.length;
    const operand = formula.slice(start, end);
    const reference = kind !== "call" || whole ? null : (referenceAnsweredBy(operand, context) ?? (inList ? null : slicedReferenceBy(operand, context)));
    return reference === null ? [] : [{ start, end, reference }];
  });
  answered.sort((first, second) => second.start - first.start);
  const pieces: string[] = [];
  const spliced: TextSpan[] = [];
  const written = { from: 0, length: 0 };
  answered.toReversed().forEach(({ start, end, reference }) => {
    const between = formula.slice(written.from, start);
    pieces.push(between, reference);
    spliced.push({ start: written.length + between.length, end: written.length + between.length + reference.length });
    written.length += between.length + reference.length;
    written.from = end;
  });
  pieces.push(formula.slice(written.from));
  return withSplicedReferencesOnSheets(pieces.join(""), spliced, context.currentSheet ?? null);
}

/** Whether `formula` is a bracketed list of more than one part (`(TAKE(A1:A2,1),A3)`), as a union is written. */
const writesList = (formula: string): boolean => {
  const written = formula.trim();
  const inner = stripOuterParens(written);
  return inner !== written && parseFunctionArgs(inner).length > 1;
};

// These evaluate an argument only when they need it, so one is never evaluated ahead for them.
const READS_ARGUMENTS_WHEN_NEEDED = new Set(["LET", "LAMBDA", DEFERRED_CALL]);

/** A function's argument, a choosing call that answers a reference handed over as that reference, as
 *  Excel hands it (`LEN(IF(TRUE,D1))` reads D1 as written, `COUNTIF(IF(TRUE,A1),">0")` reads A1). */
function handedArgument(name: string, place: number, arg: string, context: EvaluatorContext): string {
  return referenceAnsweredBy(arg, context, true) ?? slicedArgument(name, place, arg, context) ?? arg;
}

/** A slice at `place` handed over as its reference, unless the function reads that place only when it needs it. */
function slicedArgument(name: string, place: number, arg: string, context: EvaluatorContext): string | null {
  return readsArgumentWhenNeeded(name, place) ? null : slicedReferenceBy(arg, context);
}

export {
  blankAnswerFor,
  blankChosenBy,
  boundReferenceOf,
  calledReferenceOf,
  callArgumentsAsReferences,
  calledWhenNeeded,
  handingArguments,
  passingReader,
  referencedOperands,
  takesChoiceArguments,
};

// Names a catching cell may not write anywhere, called or not: a binding may stand for a built-in whose arguments the
// alike reading takes as unread, and a draw or sampler may run where an enclosing call is refused only after lifting.
const REFUSED_BESIDE_A_CATCH = new Set(["LET", "LAMBDA", ...SAMPLERS.keys()]);
const NAME_RUN = /[\p{L}_][\p{L}\p{N}_.]*/gu;

/** Whether a cell whose formula, names written in and literals in the evaluator's form, is `literalForm` may catch a
 *  missing sheet (untoldCatchScope.ts): it answers alike again, keeps what it reads (no chart or Database criteria) and
 *  writes no draw, sampler or binding (`REFUSED_BESIDE_A_CATCH`). */
export const catchesUntoldIn = (literalForm: string): boolean =>
  answersAlikeAgain(literalForm) && keepsOperand(literalForm) && !writesRefusedName(blankedLiterals(literalForm));

const writesRefusedName = (blanked: string): boolean =>
  Array.from(blanked.matchAll(NAME_RUN), ([name]) => name.toUpperCase()).some((name) => REFUSED_BESIDE_A_CATCH.has(name) || answersAnew(name));
