/**
 * Spreadsheet Calculator
 *
 * Core calculation engine with circular reference detection and cross-sheet support
 */

import { cellFormulaDepth, leaveCellFormulas } from "./drawingOffsetBase";
import { mayBeEmptyReader } from "./cellEmptiness";
import { lineBreaksAsSpaces } from "./lineBreaks";
import { enterCellScope, leaveCellScope } from "./heldDecisionVeto";
import { catchesUntoldIn } from "./answeredReferences";
import { withDrawnIndexAreaDecided } from "./drawnIndexArea";
import { cellMayHoldDecisions } from "./decisionReader";
import { parseRangeBounds, parseSingleCellRef } from "./formulaRefs";
import type { SheetData, CellValue, CalculatedSheet, CalculationError, CircularCell, FormulaInfo, FormulaValue, CalculateOptions } from "./types";
import { operatorsAndSeparatorsInPlace } from "./formulaSyntax";
import { isEmptyText } from "./cellEmpty";
import { formulaTokens } from "./formulaTokens";
import { withTypedInternalNamesUnknown } from "./typedInternalCalls";
import { isEngineName } from "./boundNames";
import { tokensWithLiteralsAsRead } from "./literalDigits";
import { withOffGridReferencesAsNames } from "./offGridReferences";
import { isObj, isRecord } from "./guards";
import { parseNumericString } from "./numericCoercion";
import { isCodeText } from "./codeText";
import { TEXT_FORMAT } from "./writtenEntry";
import { splitSheetReference } from "./sheetReference";
import { readSheetQualifier } from "./readSheetQualifier";
import { answersAlikeAhead } from "./referenceCalls";
import { callsOnlyPureFunctions } from "./computedRangeReads";
import { folded, sheetNameMatching } from "./sheetNames";
import { answeredAheadOfMissingOperand, missingSheetOperand } from "./missingSheetOperands";
import { withSheetNamedOnceAtEnds } from "./sheetRangeEnds";
import { withRangeOperandBracketsDropped, withSheetedChainsWritten } from "./rangeOperandBrackets";
import { withRedundantBracketsDropped } from "./redundantBrackets";
import { withRangeChainsBounded } from "./rangeChainBounds";
import { withTrimReferencesAsCalls } from "./trimReferences";
import { withSheetSpansWritten } from "./threeDReferences";
import { functionRegistry } from "./registry";
import type { CellCoordinates } from "./cellCoordinates";
import { boundWholeReferences, type ExtentReach, type SheetExtent } from "./wholeReferences";
import { internalLiterals } from "./stringLiterals";
import { CELL_FORM } from "./textForm";
import { withIntersectionsResolved } from "./implicitIntersection";
import { withIntersectionsWritten } from "./referenceIntersections";
import { withRangeColonSpacesClosed } from "./rangeColonSpaces";
import { withSpillReferencesAsCalls } from "./spillReference";
import { withUppercaseReferences } from "./referenceCase";
import { errorMessage } from "./guards";
import { classifyThrownError, isFormulaError, refusedSyntaxError } from "./formulaError";
import { isSpreadsheetErrorValue, REF_ERROR, SPREADSHEET_ERRORS, spreadsheetError } from "./spreadsheet-errors";
import type { CellPosition, OpenSheet, OpenSheets, ResolvedSheetRef } from "./openSheetTypes";
import { preprocessWrittenText } from "./sheetPreparation";
import { isFormulaSource } from "./rangeReading";
import { cellKey, newReadTrace, noteRead, tracedLoops, untracedCalculation, type ReadTrace } from "./readTrace";
import { newCalculationInProgress, type CalculationInProgress, type ReadArea } from "./spillProbe";
import { reachOfAnswer, type TableReach } from "./tableReach";
import { newSparklineRecord } from "./sparklineCells";
import { newPreferredFormatRecord } from "./preferredFormats";
import { calculatedWithLoops, MAX_LOOP_CALCULATIONS, MAX_REACH_CALCULATIONS, settledReach, type ReachedSheet } from "./settledCalculation";
import { sheetSpills } from "./sheetSpills";
import { arrayFormulaRanges } from "./arrayFormulaRanges";
import { fittedAnswer } from "./arrayFormulaFit";
import { sheetCellReads } from "./sheetCellReads";
import { sheetEvaluation, type CellAnswer } from "./sheetEvaluation";
import { sheetFinish } from "./sheetFinish";
import { tableSetOf } from "./tables";
import { withStructuredReferences } from "./structuredReferences";
import { rowHidingReader } from "./hiddenRows";
import { withDefinedNames } from "./definedNameExpansion";
import { sheetNameScope } from "./definedNameScope";
import { withNamesAndTablesWritten } from "./namesAndTablesWritten";
import { withPivotAnchors } from "./pivotAnchors";
import { pivotContaining, type PivotFound } from "./pivotLookup";
import { workbookIterationSettings, type IterationSettings } from "./iterationSettings";
import { iterated, passOrder, type IterationPass, type LoopValues } from "./iterativeCalculation";
import { withTablesFor, type SheetCalculation } from "./dataTableFill";
import { normalizeData } from "./normalizeData";
import { coveringShadowOf, missingSheetShadows, startsWithShadowMark, withShadowsUnread, writesShadowMark, type ShadowReading } from "./missingSheetShadows";
import { caughtMissingSheetAreas, withCaughtMissingSheetsShadowed } from "./caughtMissingReferences";

// `skipFormatting` is internal, not a public knob: a cross-sheet reference
// computes its target sheet only to READ values, so the display-formatting pass
// is skipped there — a date must stay a serial, not become "03/04/2025" that a
// downstream parseFloat reads as 3 (issue #2332).
/** How a calculation reads date text, and whether it applies the cells' format codes to the answers. */
export type SheetCalculateOptions = CalculateOptions & {
  /** Answer each value as calculated, without applying its cell's format code, so a date stays a serial number. */
  skipFormatting?: boolean;
};

/** The date order a sheet is calculated in: the workbook's own when its sheet carries one, else the calculation's. */
function sheetDateOrder(sheet: SheetData, options: CalculateOptions): { preferDDMMYYYY: boolean; monthFirstDates: boolean } {
  const owned = sheet.preferDDMMYYYY !== undefined || sheet.monthFirstDates !== undefined;
  const from = owned ? sheet : options;
  return { preferDDMMYYYY: from.preferDDMMYYYY ?? false, monthFirstDates: from.monthFirstDates ?? false };
}

/**
 * Calculates one sheet of a workbook.
 *
 * @param sheet - The sheet to calculate.
 * @param allSheets - Every sheet of the workbook, `sheet` included, for formulas that read other sheets. Left out, only `sheet` is known.
 * @param options - How date text is read, and whether format codes are applied.
 * @returns The sheet's values, formulas and problems.
 *
 * @example
 * ```ts
 * const sheets = [{ name: "T", data: [["=X!A1*2"]] }, { name: "X", data: [[21]] }];
 * calculateSheet(sheets[0], sheets).data; // [[42]]
 * ```
 */
export function calculateSheet(sheet: SheetData, allSheets?: SheetData[], options: SheetCalculateOptions = {}): CalculatedSheet {
  const order = sheetDateOrder(sheet, options);
  const plainCalculation: SheetCalculation = (each, sheets) => calculatedAsIs(each, sheets, { skipFormatting: true, ...order }).data;
  const tabled = withTablesFor(sheet, allSheets, order.preferDDMMYYYY, plainCalculation);
  return calculatedAsIs(tabled.sheet, tabled.allSheets, { ...options, ...order });
}

/** `sheet` calculated with its data tables, if any, already filled (dataTableFill.ts). */
function calculatedAsIs(sheet: SheetData, givenSheets: SheetData[] | undefined, options: SheetCalculateOptions): CalculatedSheet {
  const { allSheets, shadowSheetNames } = withMissingSheetShadows(sheet, givenSheets);
  const calculateKnowing = (trace: ReadTrace, knownReach: TableReach): ReachedSheet => {
    const reach = new Map<string, ReadArea>();
    const shared = { opened: new Map(), trace, inProgress: newCalculationInProgress(), knownReach, reach, shadowSheetNames };
    const calculated = openSheet(sheet, allSheets, options, shared).finish();
    return { calculated, reach };
  };
  const sheetNames = (allSheets ?? [sheet]).map((each) => each.name);
  // Calculated first recording nothing, so a sheet without a loop costs what it did.
  const untraced = untracedCalculation();
  const first = calculateKnowing(untraced, new Map());
  if (!untraced.closedLoop) return first.calculated;
  const settled = settledReach(calculateKnowing, first.reach, MAX_REACH_CALCULATIONS);
  // Loops are found as the first calculation met them, knowing nothing, so a sheet lists every loop
  // its calculation passes through, another sheet's included; the answers are the settled ones.
  const trace = newReadTrace();
  calculateKnowing(trace, new Map());
  const loops = tracedLoops(trace, sheetNames);
  if (loops.length === 0) return settled.calculated;
  const iteration = workbookIterationSettings(allSheets ?? [sheet]);
  if (iteration) return iteratedSheet({ sheet, allSheets, options, knownReach: settled.reach, shadowSheetNames }, loops, iteration);
  const calculateTraced = (laterTrace: ReadTrace): CalculatedSheet => calculateKnowing(laterTrace, settled.reach).calculated;
  return calculatedWithLoops(calculateTraced, trace, sheetNames, MAX_LOOP_CALCULATIONS);
}

/** The workbook with the shadows of the missing sheets its formulas catch (missingSheetShadows.ts) after its sheets, and
 *  the shadows' names; as given when there are none. */
function withMissingSheetShadows(sheet: SheetData, allSheets: SheetData[] | undefined): { allSheets: SheetData[] | undefined; shadowSheetNames: string[] } {
  const sheets = allSheets ?? [sheet];
  // The sheet calculated is read whether or not the list given holds it.
  const shadows = missingSheetShadows(sheets.includes(sheet) ? sheets : [sheet, ...sheets], placedPivotFormulas);
  const shadowSheetNames = shadows.map((shadow) => shadow.name);
  return { allSheets: shadows.length === 0 ? allSheets : [...sheets, ...shadows], shadowSheetNames };
}

/** The formulas `sheet`'s pivots place at their anchors, as a calculation places them; none for a sheet without pivots. */
function* placedPivotFormulas(sheet: SheetData): Generator<string> {
  if (!Array.isArray(sheet.pivots) || sheet.pivots.length === 0) return;
  for (const cells of withPivotAnchors(normalizeData(sheet.data), sheet.pivots, sheet.name)) {
    for (const cell of Array.isArray(cells) ? cells : []) {
      const value = isRecord(cell) ? cell["v"] : cell;
      if (typeof value === "string") yield value;
    }
  }
}

/** A formula cell's text as its answer reads it (`body`), its written source when it is read as written, the scope its answer is
 *  entered in, and the operand it names on a missing sheet. */
interface CellForms {
  readonly body: string;
  readonly missing: string | undefined;
  readonly writtenSource: string | null;
  readonly holds: boolean;
  readonly catches: boolean;
}

/** What a calculation of `sheet` is given. */
interface SheetCalculationGiven {
  sheet: SheetData;
  allSheets: SheetData[] | undefined;
  options: SheetCalculateOptions;
  knownReach: TableReach;
  shadowSheetNames: readonly string[];
}

/** The sheet calculated with its circular references iterated: each pass calculates the loop cells in
 *  pass order first, so a loop cell read before its turn reads what the last pass left, then the sheet. */
function iteratedSheet(given: SheetCalculationGiven, loops: CircularCell[][], settings: IterationSettings): CalculatedSheet {
  const sheetNames = (given.allSheets ?? [given.sheet]).map((each) => each.name);
  const loopCells = new Map(loops.flat().map((cell) => [JSON.stringify([cell.sheet, cell.row, cell.col]), cell]));
  const runPass = (previous: LoopValues) => {
    const pass: IterationPass = { previous, loopCells, values: new Map() };
    const shared = {
      opened: new Map(),
      trace: untracedCalculation(),
      inProgress: newCalculationInProgress(),
      knownReach: given.knownReach,
      reach: new Map(),
      iteration: pass,
      shadowSheetNames: given.shadowSheetNames,
    };
    const opened = openSheet(given.sheet, given.allSheets, given.options, shared);
    passOrder(loopCells.values(), sheetNames).forEach(opened.calculateLoopCell);
    return { result: opened.finish(), values: pass.values };
  };
  const { result, outcome } = iterated(runPass, settings);
  return { ...result, iteration: outcome };
}

/** What every sheet one calculation opens shares: the sheets opened, the reads traced, and the formulas being calculated. */
interface SharedCalculation {
  opened: OpenSheets;
  trace: ReadTrace;
  inProgress: CalculationInProgress;
  /** How far each formula reached in an earlier calculation of the same sheet; empty the first time. */
  knownReach: TableReach;
  /** How far each formula reaches in this one. */
  reach: Map<string, ReadArea>;
  /** The pass of an iterated calculation; none when circular references are not iterated. */
  iteration?: IterationPass;
  /** The names of the missing sheets' shadows the calculation reads (missingSheetShadows.ts), none when it has none. */
  shadowSheetNames: readonly string[];
}

/** The workbook's sheet names in order (SHEET, SHEETS); the sheet itself is one of them even when no others are given. */
function orderedSheetNames(sheet: SheetData, allSheets: SheetData[] | undefined): string[] {
  const names = (allSheets ?? []).map((each) => each.name);
  return names.includes(sheet.name) ? names : [...names, sheet.name];
}

/** How a calculation reads the shadows among `sheets` named `shadowSheetNames`; none when it has none. */
function shadowReadingOf(
  sheets: readonly SheetData[],
  shadowSheetNames: readonly string[],
  isWorkbookSheet: (name: string) => boolean,
): ShadowReading | undefined {
  if (shadowSheetNames.length === 0) return undefined;
  const built = new Set(shadowSheetNames);
  const shadowOf = coveringShadowOf(sheets.filter((each) => built.has(each.name)));
  const foldedShadowNames = new Set(shadowSheetNames.map(folded));
  const isShadowSheet = (name: string): boolean => startsWithShadowMark(name) && foldedShadowNames.has(folded(name));
  return {
    read: (formula) => withCaughtMissingSheetsShadowed(formula, isWorkbookSheet, shadowOf),
    caughtAreas: (formula) => caughtMissingSheetAreas(formula, isWorkbookSheet),
    isShadowSheet,
    spellsShadow: (text) => writesShadowMark(text) && [...foldedShadowNames].some((name) => folded(text).includes(name)),
    tabsOf: tabListsWithout(isShadowSheet),
    unread: (text) => withShadowsUnread(text, shadowSheetNames),
  };
}

/** Each list of names without those `isShadowSheet` tells, worked out once for each list. */
function tabListsWithout(isShadowSheet: (name: string) => boolean): (names: readonly string[]) => readonly string[] {
  const tabs = new WeakMap<readonly string[], readonly string[]>();
  return (names) => {
    const known = tabs.get(names) ?? names.filter((name) => !isShadowSheet(name));
    tabs.set(names, known);
    return known;
  };
}

/** Open `sheet` in `opened`: everything a cell of it needs to be calculated, nothing calculated yet.
 *  `finish` walks every cell and formats it — what calculating the sheet itself means; a sheet opened
 *  only because another one reads it is never finished, just read. */
function openSheet(
  sheet: SheetData,
  allSheets: SheetData[] | undefined,
  options: SheetCalculateOptions,
  calculation: SharedCalculation,
): { finish: () => CalculatedSheet; calculateLoopCell: (cell: CircularCell) => void } {
  const { opened, trace, inProgress, knownReach, reach } = calculation;
  const preferDDMMYYYY = options.preferDDMMYYYY ?? false;
  const monthFirstDates = options.monthFirstDates ?? false;
  const skipFormatting = options.skipFormatting ?? false;
  // Normalize malformed data structures first
  const normalizedData = withPivotAnchors(normalizeData(sheet.data), sheet.pivots, sheet.name);

  // Pre-process dates before calculation
  const processedData = preprocessWrittenText(normalizedData, preferDDMMYYYY);

  // Also preprocess all sheets if provided
  const processedAllSheets = allSheets?.map((s) => ({
    ...s,
    data: preprocessWrittenText(withPivotAnchors(normalizeData(s.data), s.pivots, s.name), preferDDMMYYYY),
  }));

  const data = processedData;
  const sheetName = sheet.name;
  const sheetNames = orderedSheetNames(sheet, allSheets);
  // A 3-D span runs over the workbook's own tabs: a shadow it would end at names no tab, as its missing sheet does.
  const tabNames = sheetNames.filter((name) => !calculation.shadowSheetNames.includes(name));
  // The sheet a written name reaches, spelled as the workbook spells it; a name no sheet has is kept.
  const workbookSheetNames = processedAllSheets?.map((each) => each.name) ?? [sheetName];
  const sheetNamed = (written: string): string => sheetNameMatching(workbookSheetNames, written) ?? written;
  // Built on first use: only a calculation with shadows asks, and its sheets all have names.
  const foldedSheetNames: { names?: ReadonlySet<string> } = {};
  const isWorkbookSheet = (written: string): boolean => {
    foldedSheetNames.names ??= new Set(workbookSheetNames.map(folded));
    return foldedSheetNames.names.has(folded(written));
  };
  const shadowReading = shadowReadingOf(processedAllSheets ?? [], calculation.shadowSheetNames, isWorkbookSheet);
  // Header cells as stored, before dates are read in them: a header is the column's name, as Excel keeps it.
  const { tables } = tableSetOf(allSheets ?? [sheet]);
  /** A formula's body with its structured references written as A1 references, before Excel's reading of it. */
  const withTables = (body: string, cell: CellCoordinates): string => withStructuredReferences(body, tables, { sheet: sheetName, ...cell });
  const nameScope = sheetNameScope(processedAllSheets ?? [sheet], sheetName);
  /** A formula's body with the defined names it uses written in, before Excel's reading of it. */
  const withNames = (body: string): string => (nameScope === null ? body : withDefinedNames(body, nameScope, CELL_FORM));
  const errors: CalculationError[] = [];
  const formulas: FormulaInfo[] = [];

  // Create a copy of the data with calculated values
  const calculated: any[][] = data.map((row) => [...row]);

  // Track cells being calculated to detect circular references
  const calculating = new Set<string>();
  // Cells whose result is already stored in `calculated`, of ANY type. A number
  // check alone missed string/error results, so a cell referenced before the
  // top loop reached it was re-evaluated (and, once formulas can throw, would
  // re-emit its error). Membership here means "read the cached value, do not
  // re-run".
  const evaluated = new Set<string>();
  // The formula cells being calculated, innermost last: a formula reading another cell calculates
  // it in between, so `ROW()` answers for whichever is on top.
  const cellsBeingCalculated: CellCoordinates[] = [];
  const sparklines = newSparklineRecord();
  const preferredFormats = newPreferredFormatRecord();
  // What an early calculation of a table changes, on any sheet, so it can be undone (spillProbe.ts).
  const { journal, loopReads } = inProgress;
  // A cell's key across every sheet of the calculation.
  const workbookKey = (row: number, col: number): string => JSON.stringify([sheetName, row, col]);
  /** An error reported, taken back if an early calculation that reported it is undone. */
  const reportError = (error: CalculationError): void => {
    const reportedBefore = errors.length;
    errors.push(shadowReading === undefined ? error : { ...error, error: shadowReading.unread(error.error) });
    journal.note(() => {
      errors.length = Math.min(errors.length, reportedBefore);
    });
  };

  // How far a sheet reaches, for bounding `A:A` and `1:1`; null for a sheet that does not exist.
  const extentOf = (name: string | null, readReach?: ExtentReach): SheetExtent | null => {
    const own = name === null ? sheetName : sheetNamed(name);
    const named = own === sheetName ? self : (opened.get(own) ?? openOther(own));
    return named ? named.extent(readReach) : null;
  };

  /** How far the data of the sheet `reference` names reaches, read as far as the reference does. */
  const sheetExtentOf = (reference: string): SheetExtent | null => {
    const bounds = parseRangeBounds(reference);
    const rangeReach = bounds ? { lastRow: bounds.endRow - 1, lastColumn: bounds.endCol } : undefined;
    return extentOf(splitSheetReference(reference)?.sheetName ?? null, rangeReach);
  };

  // The sheet's array formulas (Ctrl+Shift+Enter) by their top-left cell.
  const arrayRanges = arrayFormulaRanges(sheet.arrayFormulas);
  const formulaAt = (row: number, col: number): string | null => {
    const cell = data[row]?.[col];
    const value = isObj(cell) ? cell.v : undefined;
    return typeof value === "string" && value.startsWith("=") ? value : null;
  };
  const { spilledCells, unspilledTables, placeResult, ensureSpillsReaching, spillsPendingReaching, noteCellUndo, settleDeferredTables, sheetExtent } =
    sheetSpills({
      data,
      calculated,
      formulaAt,
      reach,
      knownReach,
      workbookKey,
      reportError,
      inProgress,
      trace,
      evaluated,
      calculating,
      resolveFormulaCell: (formulaText, position) => resolveFormulaCell(formulaText, position),
      traceKeyOf: (row, col) => traceKeyOf(row, col),
      isArrayFormulaAnchor: (row, col) => arrayRanges.has(`${row},${col}`),
    });

  /** A cell formula's body as Excel reads it: spaces beside a range's `:` dropped, brackets that change nothing dropped, a bracketed reference beside it unbracketed, a number literal past 15 significant digits cut to 15,
   *  refused (#ERROR!) where an operator or separator is out of place, a trim-range reference as its TRIMRANGE call, a range chain naming a sheet
   *  on its one sheet or #VALUE! (rangeOperands.ts), a chain of three or more references as its bounding rectangle, a reference past the grid as
   *  `#NAME?`, and an intersection of written references as their overlap. */
  const readAsExcel = (typedBody: string): string => {
    const typedTokens = formulaTokens(typedBody, SPREADSHEET_ERRORS);
    const writtenBody = withRangeColonSpacesClosed(typedBody, typedTokens);
    const writtenTokens = writtenBody === typedBody ? typedTokens : formulaTokens(writtenBody, SPREADSHEET_ERRORS);
    if (!operatorsAndSeparatorsInPlace(writtenBody, writtenTokens)) throw refusedSyntaxError();
    const plainBody = withRedundantBracketsDropped(writtenBody, writtenTokens);
    const plainTokens = plainBody === writtenBody ? writtenTokens : formulaTokens(plainBody, SPREADSHEET_ERRORS);
    const unbracketedBody = withRangeOperandBracketsDropped(plainBody, plainTokens);
    const unbracketedTokens = unbracketedBody === plainBody ? plainTokens : formulaTokens(unbracketedBody, SPREADSHEET_ERRORS);
    const literalTokens = tokensWithLiteralsAsRead(unbracketedTokens);
    const literalBody = literalTokens === unbracketedTokens ? unbracketedBody : literalTokens.map((token) => token.text).join("");
    const formulaBody = withTrimReferencesAsCalls(literalBody, literalTokens);
    const tokens = formulaBody === literalBody ? literalTokens : formulaTokens(formulaBody, SPREADSHEET_ERRORS);
    const sheeted = withSheetedChainsWritten(formulaBody, sheetName, tokens);
    const sheetedTokens = sheeted === formulaBody ? tokens : formulaTokens(sheeted, SPREADSHEET_ERRORS);
    const chained = withRangeChainsBounded(sheeted, sheetedTokens);
    const chainedTokens = chained === sheeted ? sheetedTokens : formulaTokens(chained, SPREADSHEET_ERRORS);
    const named = withOffGridReferencesAsNames(chained, (name) => functionRegistry.hasFunction(name), chainedTokens);
    return withIntersectionsWritten(named, sheetName, named === chained ? chainedTokens : undefined, (name) => functionRegistry.hasFunction(name));
  };

  /** A drawn INDEX area's value as the cell's formula would read it, a failure as its error. */
  const drawnAreaValue = (area: string, cell: CellCoordinates): FormulaValue => {
    try {
      return evaluateAnswer(internalLiterals(area), cell).value;
    } catch (failure) {
      if (!isFormulaError(failure)) throw failure;
      return spreadsheetError(classifyThrownError(failure).display);
    }
  };

  /** A formula cell's text read as its answer reads it, with what the cell's scope holds and the operand on a missing sheet. */
  const cellForms = (formulaText: string, row: number, col: number): CellForms => {
    // drop the leading "="; the literals are read as Excel writes them
    const typedNamesRead = (text: string): string => withNames(withTypedInternalNamesUnknown(text, isEngineName));
    const source = lineBreaksAsSpaces(formulaText.substring(1));
    // Read on shadows before names are written in, as the shadows are built from the cells' formulas alone.
    const shadowed = shadowReading?.read(source) ?? source;
    const resolved = withNamesAndTablesWritten(shadowed, typedNamesRead, (text) => withTables(text, { row, col }));
    const asWritten = resolved === shadowed;
    const read = withIntersectionsResolved(readAsExcel(resolved), { row, col });
    // A drawn INDEX area every reader would read again is drawn once, and the cell calculated with the value drawn.
    const written = asWritten ? withDrawnIndexAreaDecided(read, (area) => drawnAreaValue(area, { row, col })) : read;
    const writtenLiterals = internalLiterals(written);
    const body = withSheetSpansWritten(withSheetNamedOnceAtEnds(withUppercaseReferences(written)), tabNames);
    const missing = missingSheetOperand(source, sheetNames);
    const holds = cellMayHoldDecisions(resolved, writtenLiterals, sheetNames);
    return { body, missing, writtenSource: asWritten ? resolved : null, holds, catches: catchesUntoldIn(writtenLiterals) };
  };
  const answeredFormula = (body: string): string => withSpillReferencesAsCalls(internalLiterals(boundWholeReferences(body, extentOf)));

  // Evaluate one formula cell, guarding circular references, caching the result,
  // and turning a thrown failure into a typed errors[] entry plus the Excel
  // error value in the cell — never a swallowed bare string/number (#2359).
  const calculateFormulaCell = (formulaText: string, { cells, row, col }: CellPosition): CellValue => {
    const positionKey = `${row},${col}`;
    const tracedKey = trace.recording ? traceKeyOf(row, col) : null;
    if (tracedKey !== null && trace.loopCells.has(tracedKey)) return answerLoopCell(formulaText, { cells, row, col });
    if (calculating.has(positionKey)) {
      loopReads.push(workbookKey(row, col));
      trace.closedLoop = true;
      reportError({ cell: { row, col }, formula: formulaText, error: "Circular reference detected", type: "circular" });
      return 0;
    }
    if (evaluated.has(positionKey)) return cells[col];
    calculating.add(positionKey);
    inProgress.calculating.add(workbookKey(row, col));
    const loopReadsAtStart = loopReads.length;
    noteCellUndo(row, col);
    journal.note(() => evaluated.delete(positionKey));
    cellsBeingCalculated.push({ row, col });
    if (tracedKey !== null) trace.stack.push(tracedKey);
    const formulaDepth = cellFormulaDepth();
    try {
      // Read in a call that has returned, then entered and answered in this frame, not a closure's: a chain of cells each
      // reading the next holds only this frame's few values per cell.
      const forms = cellForms(formulaText, row, col);
      const enclosing = enterCellScope(forms.holds, forms.catches);
      let answered: CellAnswer;
      try {
        answered =
          forms.missing === undefined
            ? evaluateAnswer(answeredFormula(forms.body), { row, col }, arrayRanges.has(positionKey), forms.writtenSource)
            : answeredAheadOfMissingOperand(forms.missing, () =>
                evaluateAnswer(answeredFormula(forms.body), { row, col }, arrayRanges.has(positionKey), forms.writtenSource),
              );
      } finally {
        leaveCellScope(enclosing);
      }
      const { value, refusal } = answered;
      const result = placedAnswer(value, { row, col }, formulaText, loopReads.length > loopReadsAtStart, refusal);
      cells[col] = result;
      return result;
    } catch (error) {
      reach.set(workbookKey(row, col), reachOfAnswer({ row, col }, []));
      const { type, display } = classifyThrownError(error);
      reportError({ cell: { row, col }, formula: formulaText, error: errorMessage(error), type });
      // The error VALUE, not its text: a cell that reads this one must see a
      // real error, and the display pass renders it back to `#DIV/0!`.
      const errorValue = spreadsheetError(display);
      const result = arrayRanges.has(positionKey) ? placedAnswer(errorValue, { row, col }, formulaText, false, null) : errorValue;
      cells[col] = result;
      return result;
    } finally {
      leaveCellFormulas(formulaDepth);
      if (tracedKey !== null) trace.stack.pop();
      cellsBeingCalculated.pop();
      calculating.delete(positionKey);
      inProgress.calculating.delete(workbookKey(row, col));
      evaluated.add(positionKey);
    }
  };

  const traceKeyOf = (row: number, col: number): string => cellKey(trace, { sheet: sheetName, row, col });

  /** In an iterated calculation, a loop cell a formula reads before its turn in the pass, or one that
   *  closes a loop not found before: the value the last pass left. Undefined for any other read. */
  const lastPassValue = (row: number, col: number): CellValue | undefined => {
    const pass = calculation.iteration;
    if (!pass) return undefined;
    const key = workbookKey(row, col);
    const closing = calculating.has(`${row},${col}`);
    if (closing) pass.loopCells.set(key, { sheet: sheetName, row, col });
    const waiting = pass.loopCells.has(key) && !evaluated.has(`${row},${col}`) && inProgress.calculating.size > 0;
    return closing || waiting ? (pass.previous.get(key) ?? 0) : undefined;
  };

  /** A formula cell's value, calculated once; a loop cell's value is kept for the next pass. */
  const resolveFormulaCell = (formulaText: string, position: CellPosition): CellValue => {
    const earlier = lastPassValue(position.row, position.col);
    if (earlier !== undefined) return earlier;
    const value = calculateFormulaCell(formulaText, position);
    const key = workbookKey(position.row, position.col);
    if (calculation.iteration?.loopCells.has(key)) calculation.iteration.values.set(key, value);
    return value;
  };

  /** A formula cell's answer placed in the grid; an array formula's is fitted to its range first, which it then fills. */
  const placedAnswer = (value: FormulaValue, at: CellCoordinates, formulaText: string, readALoop: boolean, refusal: string | null): CellValue => {
    const range = arrayRanges.get(`${at.row},${at.col}`);
    return placeResult(range === undefined ? value : fittedAnswer(value, range), at, formulaText, readALoop, range === undefined ? refusal : null);
  };

  /** A cell on a circular reference: #REF!, reported once, never calculated; an array formula's fills its range. */
  const answerLoopCell = (formulaText: string, { cells, row, col }: CellPosition): CellValue => {
    if (!evaluated.has(`${row},${col}`)) {
      reportError({ cell: { row, col }, formula: formulaText, error: "Circular reference: the cell is part of a loop", type: "circular" });
      noteCellUndo(row, col);
      journal.note(() => evaluated.delete(`${row},${col}`));
      evaluated.add(`${row},${col}`);
      cells[col] = arrayRanges.has(`${row},${col}`) ? placedAnswer(REF_ERROR, { row, col }, formulaText, true, null) : REF_ERROR;
    }
    return REF_ERROR;
  };

  /** A read of a cell, for finding loops: of the formula there, or of the formula whose table spilled there. */
  const noteReadAt = (row: number, col: number): void => {
    if (isFormulaSource(data[row]?.[col])) noteRead(trace, traceKeyOf(row, col));
    const spilledFrom = spilledCells.get(`${row},${col}`)?.anchor;
    if (spilledFrom) noteRead(trace, traceKeyOf(spilledFrom.row, spilledFrom.col));
  };

  // The written cell is looked at first: most cells read hold no formula, and the key costs a string per read.
  const isCalculatedFormula = ({ row, col }: CellPosition): boolean => isFormulaSource(data[row]?.[col]) && evaluated.has(`${row},${col}`);
  // Read off the cell as written, since the walk copies only its value into the grid.
  const isTextFormatAt = ({ row, col }: CellPosition): boolean => {
    const written = data[row]?.[col];
    return isObj(written) && written.f === TEXT_FORMAT;
  };

  const readText = (text: string, position?: CellPosition): CellValue => {
    if (isEmptyText(text)) return 0;
    // Text typed into a Text-format cell is text, as Excel keeps it: SUM skips it, ISTEXT is TRUE.
    if (position && isTextFormatAt(position)) return text;
    return isCodeText(text) ? text : (parseNumericString(text) ?? text);
  };

  // Helper to extract raw value from cell with recursive formula evaluation
  const getRawValue = (cell: any, position?: CellPosition): CellValue => {
    if (trace.recording && position) noteReadAt(position.row, position.col);
    // A formula already calculated holds its answer, which reads as it was answered: its "" stays
    // "" and its text "1,200" stays text, as they read before it was calculated.
    if (position && isCalculatedFormula(position)) return cell;

    // Handle null/undefined cells - treat as 0
    if (cell === null || cell === undefined) return 0;

    // An already-calculated cell can hold a formula error; it stays an error.
    if (isSpreadsheetErrorValue(cell)) return cell;

    if (typeof cell === "number") return cell;

    // Text that is a number as typed ("1,200", "25%", "$1,000") reads as that number; any other text
    // stays text — "2023-01" is not 2023, "Tokyo, Japan" is not 0, and a code ("007", a 20-digit ID)
    // is not the number it spells. An empty string is 0; a text of spaces is text.
    if (typeof cell === "string") return readText(cell, position);

    // Handle new cell format {v, f}; a cell without `v` holds nothing.
    if (isObj(cell)) {
      const value = "v" in cell ? cell.v : undefined;
      // If value is a string starting with "=", it's a formula
      if (typeof value === "string" && value.startsWith("=")) {
        // Only evaluatable when we know the cell's position (for recursion +
        // circular tracking); otherwise treat as 0.
        return position ? resolveFormulaCell(value, position) : 0;
      }
      // The walk copies a plain `v` into the grid as it is, so it is read by the same rules here: a
      // cell the formula reaches before the walk does reads as it will after ("5%" as 0.05, null as 0).
      return getRawValue(value, position);
    }

    // Try to parse cell as number, but preserve strings
    const num = parseFloat(cell);
    return isNaN(num) ? cell : num;
  };

  // Resolve a possibly cross-sheet reference to the grid it reads from. Another sheet is opened in
  // the same calculation (once) and read cell by cell; null means the named sheet does not exist — the
  // caller picks the terminal action (#REF! for a single cell, [] for a range). Values read across
  // sheets are RAW: an opened sheet is never formatted, so a date reads as its serial, not "03/04/2025".
  const resolveSheetData = (fullRef: string): ResolvedSheetRef | null => {
    const qualified = readSheetQualifier(fullRef, {
      isSheet: (name) => sheetNameMatching(workbookSheetNames, name) !== null,
      calculatesAlikeAgain: (text) => answersAlikeAhead(text) && callsOnlyPureFunctions(text),
    });
    if (!qualified) return { sheetData: calculated, ref: fullRef, read: getRawValue, sheet: self };
    const name = sheetNamed(qualified.sheetName);
    const target = opened.get(name) ?? openOther(name);
    return target ? { sheetData: target.calculated, ref: qualified.ref, read: target.read, sheet: target } : null;
  };

  const openOther = (name: string): OpenSheet | null => {
    const targetSheet = processedAllSheets?.find((s) => s.name === name);
    if (!targetSheet || !targetSheet.data) return null;
    openSheet(targetSheet, processedAllSheets, { ...sheetDateOrder(targetSheet, { preferDDMMYYYY, monthFirstDates }), skipFormatting: true }, calculation);
    return opened.get(name) ?? null;
  };
  const { getCellValue, isCellEmpty, sourceSheetOf, cellFormula, cellFormat, showsDateFor, writtenCellAt, shownFormatAt } = sheetCellReads({
    resolveSheetData,
    sheetName,
    sheetNamed,
    data,
    processedAllSheets,
    spilledCells,
    formulaAt,
    preferDDMMYYYY,
  });

  /** The area the formula at a one-cell reference answered into, calculating it first (OpenSheet.answeredArea);
   *  null for a value, a blank, or a reference that is not one cell. */
  const spillAreaOf = (ref: string): ReadArea | null => {
    const resolved = cellFormula(ref) === null ? null : resolveSheetData(ref);
    const coord = resolved ? parseSingleCellRef(resolved.ref) : null;
    if (!resolved || !coord) return null;
    getCellValue(ref);
    return resolved.sheet.answeredArea(coord.row, coord.col);
  };
  const pivotTableAt = (ref: string): PivotFound | null =>
    pivotContaining(ref, { sheets: [{ ...sheet, data }, ...(processedAllSheets ?? [])], currentSheet: sheetName, sheetNamed, spillAreaOf });
  const { evaluateAnswer } = sheetEvaluation({
    data,
    spilledCells,
    sheetName,
    sheetNames,
    preferDDMMYYYY,
    monthFirstDates,
    trace,
    journal,
    cellsBeingCalculated,
    sparklines,
    preferredFormats,
    resolveSheetData,
    sourceSheetOf,
    getCellValue,
    isCellEmpty,
    mayBeCellEmpty: mayBeEmptyReader({ resolveSheetData, sourceSheetOf, isCellEmpty }),
    cellFormula,
    cellFormat,
    writtenCellAt,
    shownFormatAt,
    extentOf,
    sheetExtentOf,
    spillAreaOf,
    rowHiding: rowHidingReader(sheet, processedAllSheets, sheetNamed),
    nameScope,
    pivotTableAt,
    shadowReading,
  });

  const self: OpenSheet = {
    calculated,
    read: getRawValue,
    ensureSpillsReaching,
    spillsPendingReaching,
    isCalculated: (row, col) => evaluated.has(`${row},${col}`),
    calculateAt: (row, col) => {
      getRawValue(calculated[row]?.[col], { cells: calculated[row] ?? [], row, col });
    },
    isSpilled: (row, col) => spilledCells.has(`${row},${col}`),
    spilledCellCount: () => spilledCells.size,
    extent: sheetExtent,
    answeredArea: (row, col) => (unspilledTables.has(`${row},${col}`) ? null : (reach.get(workbookKey(row, col)) ?? null)),
    settleDeferredTables,
  };
  // Opened before anything is calculated, so a sheet that reads this one back finds it here.
  opened.set(sheetName, self);
  const { finish } = sheetFinish({
    data,
    calculated,
    formulas,
    errors,
    spilledCells,
    formulaAt,
    resolveFormulaCell,
    sheetName,
    preferDDMMYYYY,
    skipFormatting,
    opened,
    self,
    sparklines,
    preferredFormats,
    showsDateFor,
  });

  /** Calculates a loop cell of any sheet, at its turn in an iterated pass. */
  const calculateLoopCell = (cell: CircularCell): void => {
    const target = cell.sheet === sheetName ? self : (opened.get(cell.sheet) ?? openOther(cell.sheet));
    target?.calculateAt(cell.row, cell.col);
  };

  return { finish, calculateLoopCell };
}

/**
 * Calculates every sheet of a workbook. Formulas may read any sheet.
 *
 * @param sheets - The workbook's sheets, in tab order.
 * @param options - How date text is read, and whether format codes are applied.
 * @returns Each sheet calculated, in the order given.
 *
 * @example
 * ```ts
 * const [summary] = calculateWorkbook([
 *   { name: "Summary", data: [[{ v: "=Data!A1*10" }, { v: 0.25, f: "0.00%" }]] },
 *   { name: "Data", data: [[5]] },
 * ]);
 * summary.data[0]; // [50, "25.00%"]
 * ```
 */
export function calculateWorkbook(sheets: SheetData[], options: SheetCalculateOptions = {}): CalculatedSheet[] {
  return sheets.map((sheet) => calculateSheet(sheet, sheets, options));
}
