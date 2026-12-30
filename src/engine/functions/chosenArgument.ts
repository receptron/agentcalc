/**
 * The reading of an argument that is a choosing call one value decides, in a formula being calculated:
 * `chosenReading` given the evaluation the choosing functions use and the registry's test for an array
 * deciding. Each deciding argument is evaluated at most once, to test it for a table and to decide.
 */

import { isCellArray, scalarOf } from "../cellArray";
import { BLANK_ELEMENT, blankElementRead, isBlankElement } from "../blankElement";
import { letEvaluatesAlike, soleCell } from "../blankChoice";
import { evaluatesAlike } from "../answersAlike";
import { holdsChoiceHandingDraw } from "../drawnChoiceText";
import { writesOccurrence } from "../heldOccurrences";
import { mayHoldDecisions } from "../heldDecisionVeto";
import { chosenReading, type ChosenReading, type DecidingKind, type PlacedArguments } from "../chosenReading";
import { stripOuterParens } from "../outerParens";
import { isFormulaError } from "../formulaError";
import { readsArgumentWhenNeeded } from "../pieceByPieceCalls";
import { namesMissingSheet } from "../rangeArguments";
import { letAnswersOneValue } from "../letCalculation";
import { takesArgumentCount as takesCount } from "../functionArity";
import { answersChosenArgument, answersTable, decidingOperands, functionRegistry, liftedOperands, type FunctionContext } from "../registry";
import { literallyChosenArgument } from "./literalChoice";
import { withoutGroupingBrackets } from "../bracketedReference";
import { isUnion } from "../referenceAreas";
import { adjacentCallParts, answersWrittenReference } from "../writtenReferenceChoice";
import { randomCallsMade } from "../randomCalls";
import { CHOICE_OUTCOMES } from "../choiceOutcome";
import { isSpreadsheetError, spreadsheetError } from "../spreadsheet-errors";
import type { FormulaValue } from "../types";
import type { EvaluatorContext } from "../evaluatorContext";
import { REGISTERED_BUILT_INS } from "../registeredBuiltIns";
import { withDefinedNames, type NameScope } from "../definedNameExpansion";
import { CELL_FORM } from "../textForm";
import { callParts, letWrittenInPlace } from "../unionCalls";
import type { ReferenceOf } from "../referenceOf";
import { answersAlikeReadAhead, closingBracket, indexCallReference, ownFormula, resolvedCall } from "../referenceCalls";
import { blankedLiterals } from "../percentOperator";
import { parseFunctionArgs } from "../expressionText";
import { readingThrough, referenceThrough, type ArgumentReading } from "../referenceThroughChoice";
import { isDrawnTableExpression } from "../drawnTableExpression";
import { keepDecidingOperands, notingAttempt, type Attempted, type NotedOperand } from "../decidingOperands";
import { keepCaughtArgument } from "../caughtArgument";
import { argumentStarts, wholeCallIn } from "../argumentStarts";
import { passedRange } from "../passingRangeChain";
import { passesByText } from "../passingCall";
import { resolveChoiceRanges } from "../choiceRanges";
import { callsBack, rangeOperatorsBesideCalls, writesDrawingName, writesOnlyPlainNames } from "../chosenRangeChainReaders";

type Remembered = Attempted;

function attempt(evaluate: (text: string) => FormulaValue, text: string): Remembered {
  try {
    return { value: evaluate(text) };
  } catch (thrown) {
    return { thrown };
  }
}

/** `args` read by place, each evaluated once even where two are written alike (a volatile call draws
 *  once per argument): a later read answers, or throws, what the first did. */
export function placedArguments(args: string[], evaluate: (text: string) => FormulaValue): PlacedArguments {
  const seen = new Map<number, Remembered>();
  return placedReading((at) => {
    const remembered = seen.get(at) ?? attempt(evaluate, args[at] ?? "");
    seen.set(at, remembered);
    return remembered;
  });
}

/** `placedArguments` with each argument attempted knowing its place, `attemptAt`. */
function placedAttempts(args: string[], attemptAt: (text: string, at: number) => Remembered): PlacedArguments {
  const seen = new Map<number, Remembered>();
  return placedReading((at) => {
    const remembered = seen.get(at) ?? attemptAt(args[at] ?? "", at);
    seen.set(at, remembered);
    return remembered;
  });
}

/** The readings of arguments whose evaluation, once per place, `rememberedAt` answers. */
function placedReading(rememberedAt: (at: number) => Remembered): PlacedArguments {
  return {
    read: (at) => {
      const remembered = rememberedAt(at);
      if ("thrown" in remembered) throw remembered.thrown;
      return blankElementRead(scalarOf(remembered.value), "number");
    },
    answersTable: (at) => {
      const remembered = rememberedAt(at);
      return "value" in remembered && isCellArray(remembered.value);
    },
    isBlankElement: (at) => {
      const remembered = rememberedAt(at);
      return "value" in remembered && !isCellArray(remembered.value) && isBlankElement(remembered.value);
    },
  };
}

/** What a call's deciding arguments are written with: a range or an array constant, calls that may
 *  answer a table (`IF(FALSE,B1:B3,TRUE)` answers one value), or neither. */
function decidingKind(name: string, call: string): DecidingKind {
  const operands = decidingOperands(name, call);
  if (operands.length === 0) return "values";
  return operands.some(({ kind }) => kind !== "call") ? "array" : "calls";
}

const takesArgumentCount = (name: string, count: number): boolean => {
  const definition = functionRegistry.get(name);
  return definition !== undefined && takesCount(definition, count);
};

const takesLetArguments = (count: number): boolean => takesArgumentCount("LET", count);

/** `evaluate` with a failure answered as its error value, as LET holds a failed value. */
const caught =
  (evaluate: (text: string) => FormulaValue) =>
  (text: string): FormulaValue => {
    try {
      return evaluate(text);
    } catch (failure) {
      if (isFormulaError(failure)) return spreadsheetError(failure.display);
      throw failure;
    }
  };

/** A calculation written in place as a whole argument, so out of its brackets (an inlined LAMBDA
 *  writes `((A1))`): a reference is then read as the reference. A union keeps its own brackets. */
const inPlace = (written: string): string => (isUnion(written) ? written.trim() : stripOuterParens(written));

/** What a LET call `arg` is read as: its calculation with its names written in, or, when a value bound
 *  cannot be written (text, an error), the one value it answers. Null for any other text, for a table
 *  answer (read as a range is), and for a LET that may answer anew when evaluated again. */
function letReadingOf(arg: string, evaluate: (text: string) => FormulaValue, referenceOf: ReferenceOf): ChosenReading | null {
  const call = callParts(arg);
  if (call?.name !== "LET" || !letEvaluatesAlike(arg, call.args, (name) => functionRegistry.isBuiltIn(name))) return null;
  const written = letWrittenInPlace(arg, caught(evaluate), { mayAnswerTable: answersTable, referenceOf });
  if (written !== null) return { kind: "argument", text: inPlace(written), unreached: arg.trim() };
  // A table of one cell evaluates to its one value, so only the LET's text tells one value from it.
  if (!letAnswersOneValue(arg, answersTable)) return null;
  const value = evaluate(arg);
  return isCellArray(value) ? null : { kind: "value", value };
}

const CALLED_NAME = /^([A-Z][\w.]*)\s*\(/i;
// Excel calls a function only when its bracket follows the name: `XLOOKUP (` is no call.
const ADJACENT_CALLED_NAME = /^([A-Z][\w.]*)\(/i;

const isBuiltIn = (name: string): boolean => functionRegistry.isBuiltIn(name);
// A database function evaluates its criteria cells' formulas once per record, out of sight of the cell's formula.
const CHAIN_NAMES = { isBuiltIn: REGISTERED_BUILT_INS.isBuiltIn, isFunction: (name: string): boolean => functionRegistry.get(name) !== undefined };

const evaluatedAlike = (text: string): boolean => evaluatesAlike(text, isBuiltIn);

const readAheadAlike = (text: string): boolean => answersAlikeReadAhead(text, blankedLiterals(text));

/** Whether `text` answers alike each time it is evaluated: it calls only built-ins, writes no drawing, sampling or
 *  clock name anywhere (`REDUCE(1,{100},RANDBETWEEN)`), and writes no name it does not call other than a reference, a
 *  logical or one a LET binds (`REDUCE(1,{1},TICK)`, a workbook function handed by name). */
const answersAlikeEachTime = (text: string): boolean =>
  evaluatesAlike(text, CHAIN_NAMES.isBuiltIn) && !writesDrawingName(text) && writesOnlyPlainNames(text, CHAIN_NAMES);

type Pick = (args: string[], context: FunctionContext) => string | null;

interface PickingCall {
  readonly name: string;
  readonly pick: Pick;
  readonly args: string[];
}

/** A whole call to a function answering a reference it picks (XLOOKUP): its name, the picking, and its arguments. */
function pickingCall(arg: string, calledName: RegExp): PickingCall | null {
  const call = stripOuterParens(arg.trim());
  const name = (calledName.exec(call)?.[1] ?? "").toUpperCase();
  const pick = functionRegistry.get(name)?.chosenArgument;
  const open = call.indexOf("(");
  if (pick === undefined || closingBracket(blankedLiterals(call), open) !== call.length - 1) return null;
  return { name, pick, args: parseFunctionArgs(call.slice(open + 1, -1)) };
}

/** A picking call that may be read ahead, and whether it is read leaving a fallback it reads only when needed
 *  (XLOOKUP's if_not_found) unevaluated; then every argument the pick reads, and any function it hands a helper by
 *  name, must answer alike, as the fallback's draw is taken only once it is picked. */
function alikePickingCall(text: string): { picking: PickingCall; leavesFallback: boolean } | null {
  const call = stripOuterParens(text.trim());
  const whole = evaluatedAlike(call) && !holdsDrawnChoice(call) ? pickingCall(text, CALLED_NAME) : null;
  if (whole !== null) return { picking: whole, leavesFallback: false };
  // A held fallback (heldOccurrences.ts) is resolved only by a pick that reads it, so its formula may be decided ahead.
  if (!mayHoldDecisions() && !writesOccurrence(call)) return null;
  const picking = pickingCall(text, ADJACENT_CALLED_NAME);
  if (picking === null || !isBuiltIn(picking.name)) return null;
  const readsAlike = picking.args.every((arg, place) => readsArgumentWhenNeeded(picking.name, place) || readAheadAlike(arg));
  return readsAlike ? { picking, leavesFallback: true } : null;
}

/** The argument a whole call to a function answering a reference it picks (XLOOKUP) answers with, as
 *  written; null for any other text and for a call whose pick, or the argument picked, may answer anew when evaluated again. */
function pickedArgument(arg: string, context: FunctionContext): string | null {
  const reading = alikePickingCall(arg);
  if (reading === null) return null;
  const { name, pick, args } = reading.picking;
  // Such a call is evaluated as written, where a missing sheet it always reads decides its error.
  if (args.some((text, place) => !readsArgumentWhenNeeded(name, place) && namesMissingSheet(text, context.sheetNames))) return null;
  const picked = pick(args, { ...context, functionName: name, isBlankReference: context.isBlankReference ?? namesBlankCell(context) });
  return picked === null || !reading.leavesFallback || readAheadAlike(picked) ? picked : null;
}

/** Whether `text` may be decided ahead of its own evaluation: it answers alike when evaluated again, or it is a
 *  picking call that may be read ahead (`alikePickingCall`). */
const decidedAlikeAhead = (text: string): boolean => (evaluatedAlike(text) && !holdsDrawnChoice(text)) || alikePickingCall(text) !== null;

/** Whether an argument is a reference to one blank cell, for a context that does not say (one built
 *  from an evaluator's, which a lookup's blank lookup value needs). */
const namesBlankCell =
  (context: FunctionContext) =>
  (arg: string): boolean => {
    const cell = soleCell(arg);
    return cell !== null && context.isCellEmpty?.(cell) === true;
  };

/** What `arg` is read as, when it is a LET call or a choosing call one value decides (`CHOOSE(2,B1:B3,TRUE)`); null otherwise. */
export function chosenOf(arg: string, context: FunctionContext): ChosenReading | null {
  const evaluate = context.evaluateValue ?? context.evaluateFormula;
  const letReading = letReadingOf(arg, evaluate, (bound) => referenceNamedBy(bound, context));
  if (letReading !== null) return letReading;
  const picked = pickedArgument(arg, context);
  if (picked !== null) return { kind: "argument", text: picked };
  // A deciding call answering a one-cell array (`SEQUENCE(1)`) is an array, as a written `{1}` is.
  const evaluateDeciding = context.evaluateTableKeepingBlanks ?? context.evaluateTable ?? evaluate;
  if (handsDecidingOperands(arg)) return handingChosenOf(arg.trim(), context, evaluateDeciding);
  const placed = (args: string[]): PlacedArguments => placedArguments(args, evaluateDeciding);
  return chosenReading(arg, { placed, ...READING_SOURCES });
}

/** `context` for reading the whole argument `arg` a reader was handed: one that may draw, sample or read the clock
 *  anywhere reads no chosen range chain at any depth, as each choice inside it is decided again under a lift. */
export const chainReadingFor = (arg: string, context: FunctionContext): FunctionContext =>
  context.readsChosenRangeChains === true && !answersAlikeEachTime(arg) ? { ...context, readsChosenRangeChains: false } : context;

const CELL_FORMULA_ALIKE = new WeakMap<EvaluatorContext, boolean>();

/** Whether the cell's own formula as written answers alike each time: a draw anywhere in it, even in a sibling argument,
 *  lifts the calls around it and decides each choice again. Read from the cell, not the evaluator's root text, so a
 *  reader evaluated in a nested context decides as the outermost one does. */
function cellFormulaAnswersAlike(evaluator: EvaluatorContext | undefined): boolean {
  if (evaluator === undefined) return false;
  const known = CELL_FORMULA_ALIKE.get(evaluator);
  if (known !== undefined) return known;
  const alike = cellFormulaReadsChains(ownFormula(evaluator).replace(/^=/, ""), evaluator.definedNames);
  CELL_FORMULA_ALIKE.set(evaluator, alike);
  return alike;
}

/** Whether a cell's formula `body` may have its chains read: it is plain (`isPlainCellFormula`) and writes at most one
 *  range operator beside a call: a chain one reading resolves and another cannot follow would be read apart. */
const cellFormulaReadsChains = (body: string, names: NameScope | undefined): boolean => isPlainCellFormula(body, names) && rangeOperatorsBesideCalls(body) <= 1;

/** Whether a cell's formula `body` is plain: it answers alike each time, uses no defined name of `names` (one may draw,
 *  or hide behind a LET binding the scan reads as plain) and calls nothing back. */
export function isPlainCellFormula(body: string, names: NameScope | undefined): boolean {
  if (body.trim() === "" || !answersAlikeEachTime(body) || callsBack(body)) return false;
  return names === undefined || withDefinedNames(body, names, CELL_FORM) === body;
}

/** What an aggregate reading its argument `arg` reads it as (`chosenOf`), a chosen range chain passing references
 *  (passingRangeChain.ts) read as the range it bounds, as the evaluator reads that answer on its own. Only a permitted
 *  reader resolves it (chosenRangeChainReaders.ts), and only for an argument answering alike each time: a probe ahead of
 *  the call would read the chain's end cells early, and a call lifted over the aggregate decides a drawn choice again. */
export function aggregateChosenOf(arg: string, context: FunctionContext): ChosenReading | null {
  const reading = chosenOf(arg, context);
  if (reading?.kind !== "argument" || context.readsChosenRangeChains !== true || !reading.text.includes(":")) return reading;
  if (!answersAlikeEachTime(arg) || !cellFormulaAnswersAlike(context.evaluatorContext)) return reading;
  // A context built from an evaluator's (a handed argument's) is that evaluator's own.
  const evaluator = context.evaluatorContext ?? context;
  const passed = passedRange(reading.text, passesByText(takesLetArguments), (text) => resolveChoiceRanges(text, evaluator));
  return passed === null ? reading : { ...reading, text: passed };
}

const READING_SOURCES = { decidingKind, mayAnswerTable: answersTable, takesArgumentCount, surelyAnswersTable: isDrawnTableExpression };
const CALL_NAME = /^\s*([A-Za-z_][\w.]*)\s*\(/;

/** Whether `arg` is one choosing call, and nothing after it, with a call in a deciding place: its decision may hand the
 *  call's tables on. */
export function handsDecidingOperands(arg: string): boolean {
  const name = CALL_NAME.exec(arg)?.[1];
  if (name === undefined || !answersChosenArgument(name) || callParts(arg) === null) return false;
  return decidingOperands(name, arg.trim()).some(({ kind }) => kind === "call");
}

/** Whether a reader following the choosing call `choice` to its chosen argument `chosen` reads `chosen` in a scope of
 *  its own: `chosen` is a choice whose decision may hand its tables on, and the reader is committed to this occurrence.
 *  LET and picking calls are no choosing calls, so what they answer is read as before. */
export function followsToHandingChoice(choice: string, chosen: string): boolean {
  const name = CALL_NAME.exec(choice)?.[1];
  return name !== undefined && answersChosenArgument(name) && callParts(choice) !== null && handsDecidingOperands(chosen);
}

/** What a reader of one whole argument reads in place of `arg`: the choice whose decision may hand its tables on that
 *  IF or CHOOSE decided by a written literal choose (`IF(TRUE,IF(RANDARRAY(1,2)<0.2,1,2),0)`), so the reader reads and
 *  calculates that occurrence alone; `arg` itself where the chain ends anywhere else. */
export const readerArgument = (arg: string): string => handingChoiceThrough(arg) ?? arg;

function handingChoiceThrough(arg: string): string | null {
  const picked = literallyChosenArgument(arg, takesArgumentCount);
  if (picked === null) return null;
  const chosen = withoutGroupingBrackets(picked.trim());
  return handsDecidingOperands(chosen) ? chosen : handingChoiceThrough(chosen);
}

/** `chosenOf` of the choice `choice`, whose calls in deciding places are noted as the decision calculates them. Undecided
 *  once it has calculated an argument, the call is taken over its operands, which then take what was calculated. */
function handingChosenOf(choice: string, context: FunctionContext, evaluateDeciding: (text: string) => FormulaValue): ChosenReading | null {
  const noted: NotedOperand[] = [];
  const attemptNoting = notingAttempt({ cell: context.currentCell, starts: argumentStarts(choice), noted, wholeCall: wholeCallIn }, evaluateDeciding);
  const first: Attempted[] = [];
  const recording = (text: string, at: number): Attempted => {
    const attempted = attemptNoting(text, at);
    if (at === 0) first.push(attempted);
    return attempted;
  };
  const reading = chosenReading(choice, { placed: (args) => placedAttempts(args, recording), ...READING_SOURCES });
  if (reading === null) keepDecidingOperands(context.currentCell, noted, choice);
  keepFirstCaught(context, choice, first[0]);
  return reading;
}

/** Keeps a catcher's first argument as its decision evaluated it (caughtArgument.ts), for the catcher's own calculation. */
function keepFirstCaught(context: FunctionContext, choice: string, attempted: Attempted | undefined): void {
  const call = callParts(choice);
  if (call !== null && attempted !== undefined) keepCaughtArgument(context.currentCell, { name: call.name, args: call.args, text: choice }, attempted);
}

/** The argument `arg` is read as, written in its place: what a choosing call or LET chooses, the reference
 *  TAKE, DROP or XLOOKUP answers; `arg` itself when it is no such call. */
export function writtenInPlace(arg: string, context: FunctionContext): string {
  const chosen = chosenOf(arg, context);
  return chosen?.kind === "argument" ? writtenInPlace(chosen.text.trim(), context) : arg;
}

const REFERENCE_CALL = /^\s*(OFFSET|INDIRECT|TRIMRANGE|ANCHORARRAY)\s*\((.*)\)\s*$/is;

/** Whether `text` is one call and nothing after it: `OFFSET(C3,0,0):IF(TRUE,5)` is a range of two operands. */
function isOneCall(text: string): boolean {
  const written = text.trim();
  return closingBracket(blankedLiterals(written), written.indexOf("(")) === written.length - 1;
}

/** The reference an OFFSET, INDIRECT or INDEX call `text` names, or its error code; null for other text. */
function calledReference(text: string, context: FunctionContext): string | null {
  const [, name, argumentText] = REFERENCE_CALL.exec(text) ?? [];
  if (name !== undefined && argumentText !== undefined && isOneCall(text)) {
    return resolvedCall(name, argumentText, context, (base) => referenceNamedBy(base, context));
  }
  return indexCallReference(text, context, "area");
}

// What a decision cannot settle a value from: a LET or LAMBDA, which deciding reads otherwise than the call's own
// evaluation does, and a range operator or spill reference, whose shape is known only once it is resolved.
const UNSETTLED = /\b(?:LET|LAMBDA)\s*\(|:|\$?[A-Z]{1,3}\$?\d+#/i;

const tapped =
  <R>(evaluate: (text: string) => R, seen: string[]) =>
  (text: string): R => {
    seen.push(text);
    return evaluate(text);
  };

/** `context` with every text its evaluations are handed noted in `seen`. */
function noting(context: FunctionContext, seen: string[]): FunctionContext {
  const { evaluateValue, evaluateTable, evaluateTableKeepingBlanks } = context;
  return {
    ...context,
    evaluateFormula: tapped(context.evaluateFormula, seen),
    evaluateValue: evaluateValue && tapped(evaluateValue, seen),
    evaluateTable: evaluateTable && tapped(evaluateTable, seen),
    evaluateTableKeepingBlanks: evaluateTableKeepingBlanks && tapped(evaluateTableKeepingBlanks, seen),
  };
}

/** Whether a choosing call lifted over its array operands answers a shape or reads a cell its decision does not tell.
 *  Permitted are only lifted calls the decision evaluated, each occurrence once (two calls spelled alike are two
 *  draws), and unevaluated LETs of literals (`LET(x,TRUE,x)`); anything else, a range, an array constant or another
 *  call, is calculated as written. This rejects some calls that would be safe, on purpose. */
function shapedByOperands(name: string, call: string, evaluated: readonly string[]): boolean {
  const unread = [...evaluated.map((text) => text.trim())];
  return liftedOperands(name, call).some((operand) => {
    if (operand.kind !== "call") return true;
    const at = unread.indexOf(operand.text.trim());
    if (at < 0) return !isLiteralLet(operand.text);
    unread.splice(at, 1);
    return false;
  });
}

const LITERAL = /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:E[-+]?\d+)?|TRUE|FALSE|"(?:[^"]|"")*")$/i;
const BOUND_NAME = /^[A-Z_][\w.]*$/i;

/** Whether `text` is a LET binding only literals and answering one of its names. */
function isLiteralLet(text: string): boolean {
  const parts = callParts(text);
  if (parts?.name.toUpperCase() !== "LET" || parts.args.length % 2 === 0) return false;
  const args = parts.args.map((arg) => arg.trim());
  const names = args.filter((_, at) => at % 2 === 0 && at < args.length - 1);
  const values = args.filter((_, at) => at % 2 === 1);
  const body = args[args.length - 1] ?? "";
  return names.every((n) => BOUND_NAME.test(n)) && values.every((v) => LITERAL.test(v)) && names.some((n) => n.toUpperCase() === body.toUpperCase());
}

/** `decidedChoice`, read as a LET is unless it is a choosing call whose decision evaluated no LET, LAMBDA or range
 *  operator: what it reaches tells only what kind of argument it is, and its value is the call calculated as written.
 *  A picked reference (TAKE, XLOOKUP) is so read too, since its call reads the cells it picks from. */
function classifyingChoice(text: string, context: FunctionContext): ChosenReading | string | null {
  const seen: string[] = [];
  const chosen = decidedChoice(text, noting(context, seen));
  const choosing = callParts(text)?.name;
  if (chosen === null || choosing === "LET") return chosen;
  const settled =
    choosing !== undefined && !shapedByOperands(choosing, text.trim(), seen) && !seen.some((evaluated) => UNSETTLED.test(blankedLiterals(evaluated)));
  if (settled) return typeof chosen !== "string" && chosen.kind === "argument" && chosen.answeredBlank ? { kind: "value", value: BLANK_ELEMENT } : chosen;
  if (typeof chosen === "string") return { kind: "argument", text: chosen, unreached: text };
  return chosen.kind === "argument" ? { ...chosen, unreached: text } : null;
}

/** What a choosing call or LET `text` is read as, when one value decides it; the error code when deciding it fails,
 *  so the call is the error it was decided to, not decided again. */
function decidedChoice(text: string, context: FunctionContext): ChosenReading | string | null {
  try {
    return chosenOf(text, context);
  } catch (failure) {
    if (isFormulaError(failure)) return failure.display;
    throw failure;
  }
}

const CATCHERS: ReadonlySet<string> = new Set(["IFERROR", "IFNA"]);

/** The argument a choosing call or LET `text` answers with, as written, or the error code deciding it failed with. A
 *  catcher answering a value may have answered its first argument (`caughtNothingIn`). */
function chosenText(text: string, context: FunctionContext): string | null {
  const drawsBefore = randomCallsMade(context.currentCell);
  const chosen = decidedChoice(text, context);
  if (chosen === null || typeof chosen === "string") return chosen;
  if (chosen.kind === "argument") return chosen.text;
  // Only a decision that took no draw is followed again: any other could answer from a different draw.
  return randomCallsMade(context.currentCell) === drawsBefore ? caughtNothingIn(text, context) : null;
}

/** The first argument of the catcher `text` where the catcher answered it, so the reference it names is the one the
 *  catcher answers; null for any other text, for a first argument that does not answer only references written in it
 *  (`answersWrittenReference`), and for one written with a draw. */
function caughtNothingIn(text: string, context: FunctionContext): string | null {
  const call = adjacentCallParts(text);
  const [first, fallback = ""] = call?.args ?? [];
  if (call === null || !CATCHERS.has(call.name) || first === undefined) return null;
  if (!answersWrittenReference(first) || !decidedAlikeAhead(first) || !readAheadAlike(first)) return null;
  // A fallback written empty is chosen as the value 0, so only the first argument's own outcome says which answered.
  return fallback.trim() !== "" || firstAnswered(call.name, call.args, context) ? first : null;
}

/** Whether the catcher `name` over `args` answers its first argument, read as the catcher reads it. */
function firstAnswered(name: string, args: string[], context: FunctionContext): boolean {
  const evaluate = context.evaluateValue ?? context.evaluateFormula;
  try {
    const outcome = CHOICE_OUTCOMES[name]?.(args, (at) => scalarOf(evaluate(args[at] ?? "")));
    return outcome !== undefined && !("at" in outcome);
  } catch {
    return false;
  }
}

/** The reference, union or error code an argument names: through an OFFSET, INDIRECT or INDEX call
 *  left unresolved (inside an IF), and through the argument a choosing call or LET answers with
 *  (`ROW(IF(c,A5))`), a LET's names bound to such a call standing for its reference. Null for none. */
export function referenceNamedBy(arg: string, context: FunctionContext): string | null {
  const steps = { resolved: (text: string) => calledReference(text, context), chosen: (text: string) => chosenText(text, context) };
  return referenceThrough(arg, steps);
}

/** What an argument that should be a reference reads as, each choice on the way decided once: the reference or error
 *  code it names, the value a choice answered while deciding, or the argument left to calculate. */
export function argumentReading(arg: string, context: FunctionContext): ArgumentReading | null {
  const reading = readingThrough(arg, { resolved: (text) => calledReference(text, context), chosen: (text) => classifyingChoice(text, context) });
  // An error code written as the argument is that error, as it was before any calculation.
  return reading?.kind === "operand" && isSpreadsheetError(reading.text) ? { kind: "reference", text: reading.text, written: reading.text } : reading;
}

/** `argumentReading` for an argument that answers no table, its choices read as decided: the branch a choice decided
 *  on is read on, where `argumentReading` reads back the whole choice whose decision evaluated a range operator. */
export function decidedReading(arg: string, context: FunctionContext): ArgumentReading | null {
  const chosen = (text: string): ChosenReading | string | null => {
    const decided = decidedChoice(text, context);
    return typeof decided !== "string" && decided?.kind === "argument" && decided.answeredBlank ? { kind: "value", value: BLANK_ELEMENT } : decided;
  };
  const reading = readingThrough(arg, { resolved: (text) => calledReference(text, context), chosen });
  return reading?.kind === "operand" && isSpreadsheetError(reading.text) ? { kind: "reference", text: reading.text, written: reading.text } : reading;
}

/** `referenceNamedBy` for a call that may be decided ahead (`decidedAlikeAhead`), null for any other: a call
 *  whose decision holds a draw or a workbook function is never decided ahead of its own evaluation. */
export const alikeReferenceOf =
  (context: FunctionContext): ReferenceOf =>
  (text) =>
    decidedAlikeAhead(text) ? referenceNamedBy(text, context) : null;

/** Whether `text` holds a choosing call handing a draw to a helper by name and can answer no reference as a whole
 *  (`holdsChoiceHandingDraw`), so probing it for a reference would only draw it ahead of its reading. */
export const holdsDrawnChoice = (text: string): boolean => holdsChoiceHandingDraw(text, isBuiltIn);
