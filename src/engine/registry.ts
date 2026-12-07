/**
 * Spreadsheet Function Registry
 *
 * This module provides a registry system for spreadsheet functions,
 * allowing modular organization and easy extension of formula capabilities.
 */

import { FUNCTION_NAME_SOURCE } from "./functionName";
import { emptyListReading } from "./emptyListArgument";
import { flagOf } from "./logicalValues";
import type { CellValue, FormulaValue } from "./types";
import { dayFirst, holdsNumber, parseNumericString, toScalarNumber, valueOfText } from "./numericCoercion";
import { monthFirstNumericDate, readingNow } from "./timeText";
import { parseDate } from "./date-parser";
import { compareText } from "./textCollation";
import { composedCharacterFold, hasWildcard, unescapedPattern, wildcardMatcher } from "./textFold";
import { blankReadings, CRITERIA_OPERATOR } from "./criteriaBlank";
import type { ExactMatchIndex } from "./exactMatchIndex";
import type { CriteriaIndex, EqualityCriteria } from "./criteriaIndex";
import type { CriteriaCells, SparseGrid } from "./sparseCells";
import type { ReadArea } from "./spillProbe";
import { isSpreadsheetErrorValue, spreadsheetError, type SpreadsheetError } from "./spreadsheet-errors";
import { valueCriteria, valueCriteriaMatcher } from "./criteriaValue";
import { FORMULA_ERROR_VALUES, isFormulaError, propagatedError } from "./formulaError";
import { isSoleReference } from "./spillCandidate";
import { argumentArrayOperands, arrayOperands, type ArrayOperand, type CallNames } from "./arrayExpression";
import type { ErrorElements } from "./arrayEvaluation";
import type { TableShape } from "./arrayExpression";
import { parseFunctionArgs } from "./expressionText";
import { generalNumberText } from "./generalNumberText";
import { scalarOf } from "./cellArray";
import { blankElementRead } from "./blankElement";
import { switchCases } from "./functions/choose-math";
import type { SparklineChart } from "./functions/sparkline-math";
export type { CellValue };
export type CellGetter = (ref: string) => CellValue;
export type RangeGetter = (range: string) => CellValue[];
export type RawRangeGetter = (range: string) => CellValue[];

/** A range of stored values only: its cells in reading order, their exact-match index, and their
 *  index for equality criteria. */
export interface ValueOnlyRange {
  values: readonly CellValue[];
  index: () => ExactMatchIndex;
  criteria: () => CriteriaIndex;
}

export interface FunctionContext {
  /** The registry name the formula invoked, so a handler can report a failure
   *  the way the evaluator names it. */
  functionName: string;
  getCellValue: CellGetter;
  getRangeValues: RangeGetter;
  getRangeValuesRaw?: RawRangeGetter | undefined;
  getRangeValuesKeepingBlanks?: RawRangeGetter | undefined;
  /** A range's cells that are not blank, in reading order, read as `getRangeValuesKeepingBlanks` reads them. */
  getFilledRangeValues?: RawRangeGetter | undefined;
  /** The blank-keeping read with the positions holding a formula's empty text, which it gives as "" too:
   *  what a criteria range is read with. */
  getCriteriaRangeCells?: ((range: string) => CriteriaCells) | undefined;
  /** A reference reaching past the sheet, its blank cells there left out (see sparseCells.ts); null
   *  for any other argument, which `getRangeValuesKeepingBlanks` reads. */
  getSparseRangeValues?: ((range: string) => SparseGrid | null) | undefined;
  /** How many cells of a range hold something, a formula's "" included (COUNTA). */
  countFilledCells?: ((range: string) => number) | undefined;
  /** An argument's value, a calculation that fails answered as its error value. */
  evaluateFormula: (formula: string) => CellValue;
  /** An argument's value, a calculation that fails thrown: for a reader whose function answers that failure itself. */
  evaluateOrFail?: ((formula: string) => CellValue) | undefined;
  /** An argument's value, a table included where `evaluateFormula` stands it for one value. */
  evaluateValue?: ((formula: string) => FormulaValue) | undefined;
  /** An argument's value as `evaluateValue` reads it, an array's blank elements kept (blankElement.ts):
   *  only for a reader that tells a blank element from a 0. */
  evaluateKeepingBlanks?: ((formula: string) => FormulaValue) | undefined;
  /** The table a call answers as `getRangeGrid` reads it, its blank elements kept (one value as a 1×1 table). */
  getCalledTableKeepingBlanks?: ((call: string) => CellValue[][]) | undefined;
  /** A range's numbers as `getRangeValues` reads them, or a call's table's numbers with its blank elements
   *  left out rather than read as 0 (COUNT). */
  getRangeNumbersKeepingBlanks?: ((range: string) => CellValue[]) | undefined;
  /** An argument's value as `evaluateValue` reads it, except that a one-cell array stays a table
   *  (`TYPE(SEQUENCE(1))` is 64, as Excel answers). */
  evaluateTable?: ((formula: string) => FormulaValue) | undefined;
  /** A reference's cells row by row, a blank one as "", or the table a call answers. */
  getRangeGrid?: ((range: string) => CellValue[][]) | undefined;
  /** A reference whose every cell holds a stored text or number (no formula, no blank), read as
   *  `getRangeValuesRaw` reads it, with an index for exact matches; null for any other argument.
   *  Nothing in a calculation changes such cells, so the reading is made once. */
  valueOnlyRange?: ((range: string) => ValueOnlyRange | null) | undefined;
  /** Whether a referenced cell holds nothing; a formula cell never does (TRIMRANGE). */
  isCellEmpty?: ((ref: string) => boolean) | undefined;
  /** Whether an argument is nothing but a reference to a blank cell, which evaluating reads as 0. */
  isBlankReference?: ((arg: string) => boolean) | undefined;
  /** Read an ambiguous `01/02/2020` as day-first, as the sheet's own dates are. */
  preferDDMMYYYY?: boolean | undefined;
  /** The cell whose formula is being calculated, 0-based; absent outside a sheet (`ROW()`). */
  currentCell?: CellCoordinates | undefined;
  /** The name of the sheet that cell is on. */
  currentSheet?: string | undefined;
  /** The formula a referenced cell holds, as written (with its `=`), or null for a value or a blank. */
  cellFormula?: ((ref: string) => string | null) | undefined;
  /** The formula whose answer a referenced cell shows: its own, or for a cell a table spilled into on the
   *  formula's sheet, its anchor's; null for a value or a blank (SUBTOTAL's nested totals). */
  answeringFormula?: ((ref: string) => string | null) | undefined;
  /** The number format a referenced cell is written with, or null for none (CELL). */
  cellFormat?: ((ref: string) => string | null) | undefined;
  /** The format a number shows in at a referenced cell, as the display pass decides it, or null for none (TO_TEXT). */
  shownFormatAt?: ((ref: string, value: number) => string | null) | undefined;
  /** The workbook's sheets, in order (SHEET, SHEETS). */
  sheetNames?: readonly string[] | undefined;
  /** The area the formula at a one-cell reference answered into, calculated first: its own cell, or the
   *  cells its table spilled into; null for a value, a blank, or a table that could not spill (ANCHORARRAY). */
  spillAreaOf?: ((ref: string) => ReadArea | null) | undefined;
  /** Hand the calculation a chart to draw in the formula's cell (SPARKLINE). */
  drawSparkline?: ((chart: SparklineChart) => void) | undefined;
  /** Only for a call that is the cell's whole formula, of a function that `asksSpillRoom`: whether a
   *  table of this shape cannot spill from the cell, asked before building it (spillRefusal.ts). When
   *  it cannot, the cell answers #SPILL! whatever the call answers. */
  refusesTable?: ((shape: TableShape) => boolean) | undefined;
}

export interface CellCoordinates {
  row: number;
  col: number;
}

/** The too-few-arguments error, raised by the evaluator from the registry's
 *  `minArgs` before any handler runs — and by `requiredArg` for the argument a
 *  handler actually reads, so both report one wording. */
export const tooFewArgumentsError = (funcName: string, minArgs: number): Error =>
  new Error(`${funcName} requires at least ${minArgs} argument${minArgs !== 1 ? "s" : ""}`);

/** The argument at `index`, which the caller has already established is there —
 *  the registry's `minArgs` for a mandatory argument, an `args.length` branch for
 *  an optional one. An absent one means that guarantee is wrong, so it raises the
 *  arity error the guarantee should have raised. Never a default value: a
 *  substituted 0 or "" computes a plausible wrong answer, which is worse than
 *  the error the formula deserves. */
export const requiredArg = (context: FunctionContext, args: string[], index: number): string => {
  const arg = args[index];
  if (arg === undefined) throw tooFewArgumentsError(context.functionName, index + 1);
  return arg;
};

/** What an argument a function hands back as its answer is: one written empty is 0, as Excel
 *  answers `=IF(FALSE,1,)` or `=CHOOSE(1,,2)`; anything else is evaluated. */
export const answerArgument = (context: FunctionContext, arg: string): FormulaValue => (arg.trim() === "" ? 0 : context.evaluateFormula(arg));

/** An argument answered whole, a table included (IF, IFERROR and IFNA answer a chosen table as it
 *  is, where `evaluateFormula` reads a table as one value); empty, it is 0. */
export const answerArgumentWhole = (context: FunctionContext, arg: string): FormulaValue =>
  arg.trim() === "" ? 0 : (context.evaluateValue ?? context.evaluateFormula)(arg);

/** The range reader that keeps every cell, for functions whose answer depends on
 *  a range's POSITIONS rather than its numbers.
 *
 *  `getRangeValues` drops non-numeric cells, which silently renumbers the rows
 *  underneath: a criteria/value pair read that way falls out of alignment and
 *  aggregates a different row, and an index returned from it points at the wrong
 *  one. SUMIF/AVERAGEIF were moved here in #2358; MATCH/XLOOKUP in #2765.
 *
 *  Falls back to the numeric reader because `getRangeValuesRaw` is optional on
 *  `FunctionContext` — a host that predates it keeps its old behaviour rather
 *  than throwing. */
export const rawRangeReader = (context: FunctionContext): RangeGetter => context.getRangeValuesRaw ?? context.getRangeValues;

/** The positional reader with a blank cell read as "" rather than 0, for the functions that
 *  must tell a blank from a stored 0: a criteria (`"<2"` does not match a blank), a pairing
 *  (CORREL drops a row with a blank side), COUNTA. Lookups keep `rawRangeReader`, where a
 *  blank reads as 0 the way Excel's INDEX returns it. */
export const blankAwareRangeReader = (context: FunctionContext): RangeGetter => context.getRangeValuesKeepingBlanks ?? rawRangeReader(context);

export type FunctionHandler = (args: string[], context: FunctionContext) => FormulaValue;

export interface FunctionDefinition {
  name: string;
  handler: FunctionHandler;
  minArgs?: number;
  maxArgs?: number;
  description?: string;
  examples?: string[];
  category?: string;
  /** May answer a table, which spills from the formula's cell when the call is the whole formula.
   *  Only such a function's result spills; any other answering a table is #VALUE!. */
  spills?: boolean;
  /** Written by the engine itself, never by a formula's author: left out of the documented list. */
  internal?: boolean;
  /** Reads a last argument written empty as Excel does (0 or FALSE, `VLOOKUP(x,r,2,)` an exact
   *  match). Any other function is handed its arguments without it, as if it were left out. */
  readsTrailingEmpty?: boolean;
  /** For a function that spills only for some arguments: whether this call (its whole text) may
   *  answer a table. Any other call is read as one value inside an expression, as before. */
  answersTableFor?: (call: string) => boolean;
  /** For a function answering a reference it picks (XLOOKUP): the argument it answers with when one value
   *  decides it, a cell or row it finds written as its reference; null when it answers otherwise. */
  chosenArgument?: (args: string[], context: FunctionContext) => string | null;
  /** Told the shape of table the cell has room for (FunctionContext.refusesTable), when the call is
   *  the cell's whole formula, so a table too large for the sheet need not be built. */
  asksSpillRoom?: boolean;
}

// The distributions, their inverses and the counting functions take one number (or flag) in every
// argument as well; the compatibility names are listed beside the current ones, since a call is
// matched by the name it is written with.
const STATISTICAL_ELEMENTWISE = [
  "NORM.DIST",
  "NORM.S.DIST",
  "NORM.INV",
  "NORM.S.INV",
  "NORMDIST",
  "NORMSDIST",
  "NORMINV",
  "NORMSINV",
  "LOGNORM.DIST",
  "LOGNORM.INV",
  "LOGNORMDIST",
  "LOGINV",
  "T.DIST",
  "T.DIST.2T",
  "T.DIST.RT",
  "T.INV",
  "T.INV.2T",
  "TDIST",
  "TINV",
  "CHISQ.DIST",
  "CHISQ.DIST.RT",
  "CHISQ.INV",
  "CHISQ.INV.RT",
  "CHIDIST",
  "CHIINV",
  "F.DIST",
  "F.DIST.RT",
  "F.INV",
  "F.INV.RT",
  "FDIST",
  "FINV",
  "BINOM.DIST",
  "BINOM.DIST.RANGE",
  "BINOM.INV",
  "BINOMDIST",
  "CRITBINOM",
  "POISSON.DIST",
  "POISSON",
  "HYPGEOM.DIST",
  "HYPGEOMDIST",
  "NEGBINOM.DIST",
  "NEGBINOMDIST",
  "EXPON.DIST",
  "EXPONDIST",
  "GAMMA.DIST",
  "GAMMADIST",
  "GAMMA.INV",
  "GAMMAINV",
  "BETA.DIST",
  "BETADIST",
  "BETA.INV",
  "BETAINV",
  "WEIBULL.DIST",
  "WEIBULL",
  "CONFIDENCE.NORM",
  "CONFIDENCE.T",
  "CONFIDENCE",
  "STANDARDIZE",
  "PHI",
  "GAUSS",
  "FISHER",
  "FISHERINV",
  "GAMMA",
  "GAMMALN",
  "GAMMALN.PRECISE",
  "FACT",
  "FACTDOUBLE",
  "COMBIN",
  "PERMUT",
  "PERMUTATIONA",
];

// The engineering functions take one value in every argument too.
const ENGINEERING_ELEMENTWISE = [
  "BIN2DEC",
  "BIN2HEX",
  "BIN2OCT",
  "DEC2BIN",
  "DEC2HEX",
  "DEC2OCT",
  "HEX2BIN",
  "HEX2DEC",
  "HEX2OCT",
  "OCT2BIN",
  "OCT2DEC",
  "OCT2HEX",
  "BITAND",
  "BITOR",
  "BITXOR",
  "BITLSHIFT",
  "BITRSHIFT",
  "DELTA",
  "GESTEP",
  "ERF",
  "ERFC",
  "ERF.PRECISE",
  "ERFC.PRECISE",
  "CONVERT",
  "BESSELI",
  "BESSELJ",
  "BESSELK",
  "BESSELY",
  // Every complex-number function but IMSUM and IMPRODUCT, which read ranges.
  "COMPLEX",
  "IMABS",
  "IMAGINARY",
  "IMARGUMENT",
  "IMCONJUGATE",
  "IMCOS",
  "IMCOSH",
  "IMCOT",
  "IMCSC",
  "IMCSCH",
  "IMDIV",
  "IMEXP",
  "IMLN",
  "IMLOG10",
  "IMLOG2",
  "IMPOWER",
  "IMREAL",
  "IMSEC",
  "IMSECH",
  "IMSIN",
  "IMSINH",
  "IMSQRT",
  "IMSUB",
  "IMTAN",
];

// Functions that take one value in every argument: given an array there (`ABS(A1:A3)`,
// `IF(A1:A3>0,"Y","N")`), Excel evaluates them element by element and they answer a table.
const ELEMENTWISE_FUNCTIONS = new Set([
  "NOT",
  "ISBETWEEN",
  "ABS",
  "ROUND",
  "ROUNDUP",
  "ROUNDDOWN",
  "FLOOR",
  "CEILING",
  "ECMA.CEILING",
  "INT",
  "TRUNC",
  "MOD",
  "SQRT",
  // Google Sheets' conversion functions, which take one value in each argument.
  "TO_DATE",
  "TO_DOLLARS",
  "TO_PERCENT",
  "TO_PURE_NUMBER",
  "TO_TEXT",
  "EPOCHTODATE",
  "POWER",
  "EXP",
  "LN",
  "LOG10",
  "LOG",
  "SIGN",
  "EVEN",
  "ODD",
  "LEN",
  "UPPER",
  "LOWER",
  "PROPER",
  "TRIM",
  "LEFT",
  "RIGHT",
  "MID",
  "TEXT",
  "VALUE",
  "SUBSTITUTE",
  "REPLACE",
  "REGEXTEST",
  "REGEXEXTRACT",
  "REGEXREPLACE",
  "FIND",
  "SEARCH",
  "REPT",
  "EXACT",
  "CHAR",
  "CODE",
  "CONCATENATE",
  "CLEAN",
  "UNICHAR",
  "UNICODE",
  "FIXED",
  "DOLLAR",
  "USDOLLAR",
  "BAHTTEXT",
  "NUMBERVALUE",
  "T",
  "YEAR",
  "MONTH",
  "DAY",
  "HOUR",
  "MINUTE",
  "SECOND",
  "WEEKDAY",
  "DATE",
  "TIME",
  "EDATE",
  "EOMONTH",
  "ISNUMBER",
  "ISTEXT",
  "ISNONTEXT",
  "ISBLANK",
  "ISERROR",
  "ISERR",
  "ISNA",
  "ISLOGICAL",
  "ISEVEN",
  "ISODD",
  "ADDRESS",
  "HYPERLINK",
  "SIN",
  "COS",
  "TAN",
  "ASIN",
  "ACOS",
  "ATAN",
  "ATAN2",
  "SINH",
  "COSH",
  "TANH",
  "ASINH",
  "ACOSH",
  "ATANH",
  "COT",
  "CSC",
  "SEC",
  "COTH",
  "CSCH",
  "SECH",
  "ACOT",
  "ACOTH",
  "RADIANS",
  "DEGREES",
  "SQRTPI",
  "CEILING.MATH",
  "FLOOR.MATH",
  "CEILING.PRECISE",
  "FLOOR.PRECISE",
  "ISO.CEILING",
  "ROMAN",
  "ARABIC",
  "BASE",
  "DECIMAL",
  "COMBINA",
  "QUOTIENT",
  "MROUND",
  "RANDBETWEEN",
  "N",
  "ERROR.TYPE",
  "DATEDIF",
  "DATEVALUE",
  "TIMEVALUE",
  "DAYS",
  "DAYS360",
  "YEARFRAC",
  "WEEKNUM",
  "ISOWEEKNUM",
  "FV",
  "PV",
  "PMT",
  "NPER",
  "RATE",
  "IPMT",
  "PPMT",
  "SLN",
  "SYD",
  "DB",
  "DDB",
  "EFFECT",
  "NOMINAL",
  "CUMIPMT",
  "CUMPRINC",
  "VDB",
  "PDURATION",
  "RRI",
  "ISPMT",
  "DOLLARDE",
  "DOLLARFR",
  "COUPDAYBS",
  "COUPDAYS",
  "COUPDAYSNC",
  "COUPNCD",
  "COUPNUM",
  "COUPPCD",
  "PRICE",
  "YIELD",
  "DURATION",
  "MDURATION",
  "DISC",
  "INTRATE",
  "RECEIVED",
  "PRICEDISC",
  "YIELDDISC",
  "PRICEMAT",
  "YIELDMAT",
  "TBILLEQ",
  "TBILLPRICE",
  "TBILLYIELD",
  "ACCRINTM",
  "ACCRINT",
  "ODDFPRICE",
  "ODDFYIELD",
  "ODDLPRICE",
  "ODDLYIELD",
  "AMORLINC",
  "AMORDEGRC",
  "VALUETOTEXT",
  "ENCODEURL",
  "LENB",
  "LEFTB",
  "RIGHTB",
  "MIDB",
  "FINDB",
  "SEARCHB",
  "REPLACEB",
  "ASC",
  "DBCS",
  "JIS",
  // Google Sheets' operator functions, which take one value in each argument as their operators do.
  "ADD",
  "MINUS",
  "MULTIPLY",
  "DIVIDE",
  "POW",
  "EQ",
  "NE",
  "GT",
  "GTE",
  "LT",
  "LTE",
  "UMINUS",
  "UPLUS",
  "UNARY_PERCENT",
  ...STATISTICAL_ELEMENTWISE,
  ...ENGINEERING_ELEMENTWISE,
]);

/** Whether the function named `name` is evaluated element by element over an array argument. */
export const isElementwise = (name: string): boolean => ELEMENTWISE_FUNCTIONS.has(name.toUpperCase());

// Functions that take one value in some arguments only (by position from 0): evaluated element by
// element over an array there, while the others read their ranges as ranges (`LOOKUP(A1:A3, B:B, C:C)`).
// Excel takes up to this many range and criteria pairs in COUNTIFS, SUMIFS and the like.
const MAX_CRITERIA_PAIRS = 127;

/** The places of the criteria in a call whose first criteria stands at `first`, one every second argument. */
const criteriaPlaces = (first: number): number[] => Array.from({ length: MAX_CRITERIA_PAIRS }, (_, pair) => first + 2 * pair);

const DATABASE_FUNCTIONS = ["DAVERAGE", "DCOUNT", "DCOUNTA", "DGET", "DMAX", "DMIN", "DPRODUCT", "DSTDEV", "DSTDEVP", "DSUM", "DVAR", "DVARP"];
// A D-function's field may name its column by a cell holding the label, so a reference there is read as
// one: two cells are #VALUE! (`DSUM(A1:F11,E1:F1,A14:A15)`, `INDIRECT("F1:G1")` too), where an array
// constant answers field by field.
const LIFTS_NO_REFERENCE = new Set(DATABASE_FUNCTIONS);

const K_TH_OF_A_LIST = ["LARGE", "SMALL", "PERCENTILE", "PERCENTILE.INC", "PERCENTILE.EXC", "QUARTILE", "QUARTILE.INC", "QUARTILE.EXC"];

// Functions that read a list (cash flows, data points, a database) beside arguments that are one value
// each: a guess, a rate, an x, a field, a k, a flag. An array in one of those makes Excel answer element
// by element (`LARGE(A1:A9,{1,2})`, `IRR(A1:A3,{0.1,0.2})`), each element a call's answer or, for a
// call that answers a table (SEQUENCE, LINEST), that table's first cell.
const ONE_VALUE_BESIDE_A_LIST: Readonly<Record<string, readonly number[]>> = {
  SEQUENCE: [0, 1, 2, 3],
  IRR: [1],
  MIRR: [1, 2],
  XNPV: [0],
  XIRR: [2],
  FORECAST: [0],
  "FORECAST.LINEAR": [0],
  LINEST: [2, 3],
  LOGEST: [2, 3],
  TREND: [3],
  GROWTH: [3],
  ...Object.fromEntries(DATABASE_FUNCTIONS.map((name) => [name, [1]])),
  ...Object.fromEntries(K_TH_OF_A_LIST.map((name) => [name, [1]])),
};

// A lookup value, and the column, row or mode beside it, is one value; the table is read whole.
// A criteria is one value too (`SUM(COUNTIF(A:A,{"a","b"}))` counts each); its range is read whole.
// The holidays of WORKDAY and NETWORKDAYS are a list, and so are the delimiters of TEXTBEFORE and TEXTAFTER.
const PARTLY_ELEMENTWISE: Readonly<Record<string, readonly number[]>> = {
  LOOKUP: [0],
  FVSCHEDULE: [0],
  SERIESSUM: [0, 1, 2],
  WORKDAY: [0, 1],
  NETWORKDAYS: [0, 1],
  "WORKDAY.INTL": [0, 1, 2],
  "NETWORKDAYS.INTL": [0, 1, 2],
  TEXTBEFORE: [0, 2, 3, 4, 5],
  TEXTAFTER: [0, 2, 3, 4, 5],
  VLOOKUP: [0, 2, 3],
  HLOOKUP: [0, 2, 3],
  MATCH: [0, 2],
  XMATCH: [0, 2, 3],
  XLOOKUP: [0],
  "FORECAST.ETS": [0],
  "FORECAST.ETS.CONFINT": [0],
  INDEX: [1, 2],
  COUNTIF: [1],
  SUMIF: [1],
  AVERAGEIF: [1],
  COUNTIFS: criteriaPlaces(1),
  SUMIFS: criteriaPlaces(2),
  AVERAGEIFS: criteriaPlaces(2),
  MAXIFS: criteriaPlaces(2),
  MINIFS: criteriaPlaces(2),
  ...ONE_VALUE_BESIDE_A_LIST,
};

// IF, IFERROR and IFNA choose one of their arguments by the first, IFS by its conditions, CHOOSE by its
// index and SWITCH by its expression and case values. An array in a deciding argument makes them answer
// element by element over every argument, paired up (`IF(A1:A3>0,B1:B3,0)`). One value in each makes
// them answer the chosen argument whole, and the others are never evaluated (`IF(FALSE,SORT(A1:A9),1)`
// is 1), as in Excel. The places are given the call's argument count: SWITCH's default does not decide.
const DECIDING_ARGUMENTS: Readonly<Record<string, (argCount: number) => readonly number[]>> = {
  IF: () => [0],
  IFERROR: () => [0],
  IFNA: () => [0],
  IFS: () => criteriaPlaces(0),
  CHOOSE: () => [0],
  SWITCH: (argCount) => [0, ...switchCases(argCount).pairs.map(({ valueAt }) => valueAt)],
};

/** Whether the function named `name` answers one of its arguments whole, a table included. */
export const answersChosenArgument = (name: string): boolean => Object.hasOwn(DECIDING_ARGUMENTS, name.toUpperCase());

/** The places of a choosing function's deciding arguments, for a call with `argCount` arguments. */
const decidingArgumentPlaces = (name: string, argCount: number): readonly number[] => DECIDING_ARGUMENTS[name.toUpperCase()]?.(argCount) ?? [];

/** The places of the arguments that decide which argument a choosing function's `call` answers. */
function decidingPlaces(name: string, call: string): readonly number[] {
  const inner = call.slice(call.indexOf("(") + 1, call.lastIndexOf(")"));
  return decidingArgumentPlaces(name, parseFunctionArgs(inner).length);
}

/** The array operands written in the arguments that decide a choosing function's `call`. */
export const decidingOperands = (name: string, call: string): ArrayOperand[] => argumentArrayOperands(call, CALL_NAMES, decidingPlaces(name, call));

/** The array operands a call to `name` is evaluated element by element over (none for most functions). */
export function liftedOperands(name: string, call: string): ArrayOperand[] {
  if (isElementwise(name)) return argumentArrayOperands(call, CALL_NAMES);
  if (answersChosenArgument(name)) {
    const decides = decidingOperands(name, call).length > 0;
    return decides ? argumentArrayOperands(call, CALL_NAMES) : [];
  }
  const positions = PARTLY_ELEMENTWISE[name.toUpperCase()];
  if (positions === undefined) return [];
  const operands = argumentArrayOperands(call, CALL_NAMES, positions);
  return LIFTS_NO_REFERENCE.has(name.toUpperCase()) ? operands.filter(({ kind }) => kind !== "range") : operands;
}

// Of those, the ones that answer about an error rather than with it, so an error element must reach
// them; any other function's element that is an error is that error.
const ERROR_READING_FUNCTIONS = new Set([
  "IF",
  "IFERROR",
  "IFNA",
  "ISNUMBER",
  "ISTEXT",
  "ISNONTEXT",
  "ISBLANK",
  "ISERROR",
  "ISERR",
  "ISNA",
  "ISLOGICAL",
  "ERROR.TYPE",
  "VALUETOTEXT",
]);

/** How an error element reaches the elementwise function named `name` (see `ErrorElements`). */
export const errorElementsFor = (name: string): ErrorElements => (ERROR_READING_FUNCTIONS.has(name.toUpperCase()) ? "written" : "answer");

/** The arguments a function's handler is given: a last one written empty is dropped unless the
 *  function reads it (see `readsTrailingEmpty`) or reads it as a list value (`=COUNT(1,)` is 2). */
export const handedArguments = (args: string[], definition: FunctionDefinition): string[] => {
  const readsLastEmpty = definition.readsTrailingEmpty === true || emptyListReading(definition.name.toUpperCase()) !== "leftOut";
  return readsLastEmpty || args.at(-1)?.trim() !== "" ? args : args.slice(0, -1);
};

class FunctionRegistry {
  private functions = new Map<string, FunctionDefinition>();
  // A workbook's own functions, visible only while that workbook is being calculated. The
  // registry is one for the whole app, and two open workbooks must not see each other's.
  private overlay: ReadonlyMap<string, FunctionDefinition> | null = null;

  register(def: FunctionDefinition): void {
    this.functions.set(def.name.toUpperCase(), def);
  }

  get(name: string): FunctionDefinition | undefined {
    const key = name.toUpperCase();
    return this.functions.get(key) ?? this.overlay?.get(key);
  }

  hasFunction(name: string): boolean {
    const key = name.toUpperCase();
    return this.functions.has(key) || (this.overlay?.has(key) ?? false);
  }

  /** Whether `name` is one of the engine's own functions, which a workbook may not redefine. */
  isBuiltIn(name: string): boolean {
    return this.functions.has(name.toUpperCase());
  }

  /** Run `calculate` with `functions` (keyed by upper-case name) visible as well. Only for a
   *  synchronous calculation: nothing else can run between setting the overlay and taking it off. */
  withOverlay<T>(functions: ReadonlyMap<string, FunctionDefinition>, calculate: () => T): T {
    const previous = this.overlay;
    this.overlay = functions;
    try {
      return calculate();
    } finally {
      this.overlay = previous;
    }
  }

  getAllFunctions(): FunctionDefinition[] {
    return Array.from(this.functions.values());
  }

  getFunctionsByCategory(): Map<string, FunctionDefinition[]> {
    const categories = new Map<string, FunctionDefinition[]>();

    for (const func of Array.from(this.functions.values()).filter((definition) => definition.internal !== true)) {
      const category = func.category || "Other";
      if (!categories.has(category)) {
        categories.set(category, []);
      }
      categories.get(category)!.push(func);
    }

    return categories;
  }
}

export const functionRegistry = new FunctionRegistry();

/** How a scan of a formula's text tells calls, and calls that may answer a table, from other names. */
export const CALL_NAMES: CallNames = {
  isCall: (name) => isCallableName(name),
  answersTable: (name, call) => {
    const definition = functionRegistry.get(name);
    if (definition?.answersTableFor) return definition.answersTableFor(call);
    if (definition?.spills === true) return true;
    // A choosing function may answer a table it was given in any argument.
    return answersChosenArgument(name) ? argumentArrayOperands(call, CALL_NAMES).length > 0 : liftedOperands(name, call).length > 0;
  },
};

/** Whether `text` is a formula that may answer a table and is not a reference: a call to a
 *  function that may answer one (`SORT(A1:A9)`), an array constant, or an expression over arrays
 *  (`A1:A9*2`). An argument read as a range is then read as that table's cells (`SUM(A1:A9*2)`). */
export function answersTable(text: string): boolean {
  return !isSoleReference(text) && arrayOperands(text, CALL_NAMES).length > 0;
}

const FUNCTION_NAME = new RegExp(`^${FUNCTION_NAME_SOURCE}$`, "i");

/** Whether `name` written before "(" in a formula is a function call: any name is, registered or not,
 *  and an unknown one reports #NAME?. A cell on Excel's grid called (`SHA256(A1)`) is #REF! before this is asked. */
export const isCallableName = (name: string): boolean => FUNCTION_NAME.test(name);

/** Whether `name` names a function a formula may write, the engine's own internal ones left out: written
 *  without a call, it is that function as a value. */
export const isFunctionValueName = (name: string): boolean =>
  FUNCTION_NAME.test(name) && functionRegistry.hasFunction(name) && functionRegistry.get(name)?.internal !== true;

/**
 * Lenient numeric coercion for range aggregation: anything unreadable is 0.
 * PINNED behaviour (booleans are 0, not Excel's 1/0) — the string parsing lives
 * in numericCoercion.parseNumericString, shared with the strict scalar read.
 */
export function toNumber(value: CellValue): number {
  if (typeof value === "number") return value;
  return parseNumericString(String(value)) ?? 0;
}

/** A value read as a number by a function that takes one, as Excel reads it: an error is that error
 *  (`=SQRT(#N/A)` is #N/A), a logical value 1 or 0, text that is a number that number, and any other
 *  text #VALUE! (`=ROUND("a",1)`), where `toNumber`, for range reads, makes both of the last 0. */
export const numberOrError = (value: CellValue, preferDDMMYYYY: boolean): number | SpreadsheetError => toScalarNumber(value, preferDDMMYYYY);

/** An argument read as a number (`numberOrError`); one written empty (`ROUND(1.5,)`) and a blank cell
 *  are 0. An error is raised, so the first one, left to right, is the function's answer and later
 *  arguments are not read (`=POWER(#N/A,1/0)` is #N/A). */
export function numberArgument(arg: string, context: FunctionContext): number {
  if (arg.trim() === "" || context.isBlankReference?.(arg) === true) return 0;
  const value = numberOrError(context.evaluateFormula(arg), dayFirst(context));
  if (isSpreadsheetErrorValue(value)) throw propagatedError(value.code);
  return value;
}

/** An argument read as a flag (`flagOf`): one written empty and a blank cell are FALSE. */
export const flagArgument = (arg: string, context: FunctionContext): boolean | SpreadsheetError =>
  flagOf(arg.trim() === "" || context.isBlankReference?.(arg) === true ? null : context.evaluateFormula(arg));

/** A value as text, as Excel writes it: a logical value is TRUE or FALSE, a number as General writes it. */
export function toString(value: CellValue): string {
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return typeof value === "number" ? generalNumberText(value) : String(value);
}

/** An argument's value as a text function reads it: a blank cell named alone, or a blank element, is "",
 *  as Excel reads a blank cell where text is read (blankElement.ts). */
export function valueReadAsText(arg: string, context: FunctionContext): CellValue {
  if (context.isBlankReference?.(arg) === true) return "";
  if (!context.evaluateKeepingBlanks) return context.evaluateFormula(arg);
  return blankElementRead(scalarOf(context.evaluateKeepingBlanks(arg)), "text");
}

const REGEXP_METACHARACTERS = /[.*+?^${}()|[\]\\]/;

const escapeRegExpChar = (char: string): string => (REGEXP_METACHARACTERS.test(char) ? `\\${char}` : char);

// One criteria token: `~x` (an escaped character) or any single character. The
// escape branch needs a following character, so a TRAILING `~` falls through to
// the single-character branch and stands for itself.
const CRITERIA_TOKEN = /~([\s\S])|[\s\S]/g;

/** A wildcard pattern (`*`, `?`, `~` escaping the next character) as a regular expression's source. */
export const criteriaRegexSource = (pattern: string): string =>
  pattern.replace(CRITERIA_TOKEN, (token, escaped: string | undefined) => {
    if (escaped !== undefined) return escapeRegExpChar(escaped);
    if (token === "*") return ".*";
    if (token === "?") return ".";
    return escapeRegExpChar(token);
  });

/** How a criteria's text is matched: the fold a pattern and the texts are read with, and whether a
 *  pattern without a wildcard is read with it too (a lookup's) or compared as compareText does (a criteria's). */
export interface PatternReading {
  fold: (text: string) => string;
  foldsEveryPattern: boolean;
}

export const CRITERIA_READING: PatternReading = { fold: composedCharacterFold, foldsEveryPattern: false };

/** Match text the way a criteria does: equal as compareText finds it, or, where the pattern holds a
 *  wildcard (`*` any run, `?` one character, `~` escaping the next), by the pattern once both are folded. */
function textMatcher(pattern: string, reading: PatternReading): (text: string) => boolean {
  if (reading.foldsEveryPattern || hasWildcard(pattern)) return wildcardMatcher(pattern, reading.fold);
  const literal = unescapedPattern(pattern);
  return (text) => compareText(text, literal) === 0;
}

/** A numeric criteria compares text as written, case aside: Excel's `"2"` skips "²", though `"2"="²"`. */
function writtenTextMatcher(pattern: string): (text: string) => boolean {
  const regex = new RegExp(`^${criteriaRegexSource(pattern)}$`, "iu");
  return (text) => regex.test(text);
}

const UNREADABLE_FORMULA = FORMULA_ERROR_VALUES.unknown;

/**
 * Helper to parse criteria for conditional functions like COUNTIF, SUMIF
 * Returns a comparison function that tests if a value matches the criteria
 */
export function parseCriteria(criteria: string, preferDDMMYYYY = false, reading: PatternReading = CRITERIA_READING): (value: CellValue) => boolean {
  // The criteria is the value its argument evaluated to, compared as written: its spaces and quotes
  // are part of it (`" x"` does not match `x`).
  // A bare `=` matches a blank cell and a bare `<>` any cell that is not blank.
  if (criteria === "=") return (v) => String(v) === "";
  if (criteria === "<>") return (v) => String(v) !== "";

  const [, op, value] = criteria.match(CRITERIA_OPERATOR) ?? [];
  if (op !== undefined && value !== undefined) {
    // The number after an operator may stand apart from it (`">= 5"`).
    const numValue = criteriaNumber(value.trim(), preferDDMMYYYY);

    // `=` / `<>` compare like the bare criteria does — text as compareText does,
    // with wildcards, or the number. `<>` is exactly its negation.
    const equals = matchesTextOrNumber(value, preferDDMMYYYY, reading);
    // An ordering against a number compares numbers only: Excel's `"<2"` matches neither a blank
    // nor text, which toNumber would both read as 0. Against text it orders text cells, as `<` does.
    const ordered = isNaN(numValue) ? orderedText(value) : orderedNumber(numValue);
    switch (op) {
      case ">":
        return ordered((order) => order > 0);
      case ">=":
        return ordered((order) => order >= 0);
      case "<":
        return ordered((order) => order < 0);
      case "<=":
        return ordered((order) => order <= 0);
      case "=":
      case "==":
        return equals;
      case "!=":
      case "<>":
        return (v) => !equals(v);
      default:
        return () => false;
    }
  }

  return matchesTextOrNumber(criteria, preferDDMMYYYY, reading);
}

type OrderedMatcher = (test: (order: number) => boolean) => (value: CellValue) => boolean;

/** Matchers of the numbers that sort against `criteriaNumber` as `test` asks. */
const orderedNumber =
  (criteriaNumber: number): OrderedMatcher =>
  (test) =>
  (value) =>
    holdsNumber(value) && test(toNumber(value) - criteriaNumber);

/** Matchers of the text cells that sort against `criteriaText` as `test` asks, case-insensitively. */
// Text that begins with another operator (`">="` read as `>` then `=`) or names a logical value is
// left matching nothing, as before: how Excel orders against those is not settled.
const UNSETTLED_TEXT = /^(?:[<>=!]|true$|false$)/i;

const orderedText =
  (criteriaText: string): OrderedMatcher =>
  (test) =>
  (value) =>
    !UNSETTLED_TEXT.test(criteriaText) && typeof value === "string" && value !== "" && test(compareText(value, criteriaText));

/** The number a criteria compares against: a date's serial (cells hold dates as serials), a
 *  numeric-month date read as `monthFirstNumericDate` reads it, else the number the text holds,
 *  read as VALUE reads it (`"5%"` is 0.05, `"1,200"` is 1200, `"1/2"` this year's January 2,
 *  `"12:00"` 0.5). */
function criteriaNumber(text: string, preferDDMMYYYY: boolean): number {
  const reading = readingNow(preferDDMMYYYY);
  const numeric = monthFirstNumericDate(text, reading);
  const date = numeric === null ? parseDate(text, preferDDMMYYYY) : numeric.serial;
  return date ?? valueOfText(text, reading) ?? NaN;
}

/** A value matches when its text matches the criteria (as compareText compares, with
 *  wildcards) or, for a numeric criteria, when its number is equal. */
function matchesTextOrNumber(criteria: string, preferDDMMYYYY: boolean, reading: PatternReading): (value: CellValue) => boolean {
  const numCriteria = criteriaNumber(criteria, preferDDMMYYYY);
  const hasNumber = !isNaN(numCriteria);
  const matchesText = hasNumber ? writtenTextMatcher(criteria) : textMatcher(criteria, reading);
  // Text patterns match text (a boolean as its name), never a number: Excel's `"1*"` skips
  // the number 10, and `0` does not match a text cell that toNumber would read as 0.
  return (value) => (typeof value !== "number" && matchesText(String(value))) || (hasNumber && holdsNumber(value) && toNumber(value) === numCriteria);
}

/** The text and number an equality criteria (`"apple"`, `"5"`, `"=5"`) compares, as parseCriteria
 *  reads it; null for any other criteria. */
export function equalityCriteria(criteria: string, preferDDMMYYYY = false): EqualityCriteria | null {
  if (criteria === "=" || criteria === "<>") return null;
  const [, op, value] = criteria.match(CRITERIA_OPERATOR) ?? [];
  if (op === undefined || value === undefined) return { text: criteria, number: criteriaNumber(criteria, preferDDMMYYYY) };
  return op === "=" || op === "==" ? { text: value, number: criteriaNumber(value, preferDDMMYYYY) } : null;
}

/** A criteria argument's matcher, and the equality it tests where it is one (null otherwise). The
 *  matcher reads "" as a blank cell; a cell holding a formula's empty text is matched by `matchesEmptyText`. */
export interface CriteriaMatch {
  matches: (value: CellValue) => boolean;
  equality: EqualityCriteria | null;
  matchesEmptyText: boolean;
}

/** What a criteria argument evaluates to, an error raised on the way included (`"<>"&B1` with B1
 *  #N/A is #N/A). A formula that cannot be read (#ERROR!) still fails the call. */
function criteriaValueOf(context: FunctionContext, arg: string): CellValue {
  try {
    return context.evaluateFormula(arg);
  } catch (failure) {
    if (isFormulaError(failure) && failure.display !== UNREADABLE_FORMULA) return spreadsheetError(failure.display);
    throw failure;
  }
}

/** The matcher and equality for the criteria argument at `index`. A criteria that is or names a
 *  logical or an error matches the cells holding it (`valueCriteria`), so an error is not the answer. */
export function criteriaMatchArg(context: FunctionContext, args: string[], index: number): CriteriaMatch {
  const criteria = criteriaValueOf(context, requiredArg(context, args, index));
  const value = valueCriteria(criteria);
  if (value) {
    const matches = valueCriteriaMatcher(value);
    return { matches, equality: null, matchesEmptyText: matches("") };
  }
  const text = String(criteria);
  const parsed = parseCriteria(text, context.preferDDMMYYYY);
  const { blank, emptyText } = blankReadings(text, parsed(""));
  return { matches: (cell) => (cell === "" ? blank : parsed(cell)), equality: equalityCriteria(text, context.preferDDMMYYYY), matchesEmptyText: emptyText };
}

/** The matcher for the criteria argument at `index`.
 *
 *  A criteria is an expression like any other argument: `">=2"`, `C1`, `">="&C1`. Reading its
 *  source text instead matched `C1` against the letters "C1", so a criteria held in a cell or
 *  built with `&` matched nothing and the function answered a silent 0. */
export function criteriaArg(context: FunctionContext, args: string[], index: number): (value: CellValue) => boolean {
  return criteriaMatchArg(context, args, index).matches;
}
