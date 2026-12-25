/**
 * CRONBACH.ALPHA, ICC, FLEISS.KAPPA, KRIPPENDORFF.ALPHA and KENDALL.W: not Excel or Sheets functions; scale
 * reliability and agreement among several raters, as pingouin, statsmodels, the krippendorff package and
 * scipy compute them. The rules live in reliability-math.ts, rater-agreement-math.ts and rating-table-math.ts.
 */

import { parseFunctionArgs } from "../expressionText";
import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { FLEISS_METHODS, fleissKappa, aggregateRaters, KRIPPENDORFF_LEVELS, krippendorffAlpha, kendallW, type KendallW } from "./rater-agreement-math";
import { countRows, labelRows, numberRows, unitRatings } from "./rating-table-math";
import { cronbachAlpha, ICC_NAMES, ICC_TYPES, iccCoefficients, iccTable, meanSquares, tooSmall, type CronbachFit, type IccType } from "./reliability-math";
import { booleanArg, cellGridUnlessOversized, optionalNumberArg, type Read } from "./table-args";
import { isSparse } from "./cellBlock";
import { statisticCell } from "./testResult";
import { DETAIL_SPILLS } from "./testArgs";
import { wordArg } from "./wordArg";

const [OPTION_AT, LAST_AT] = [1, 2];
const DEFAULT_CONFIDENCE = 0.95;
const MIN_RATERS = 2;

/** The table at 0 read as complete numeric rows, #N/A for fewer than two rows or columns. */
function numberTable(args: string[], context: FunctionContext): Read<number[][]> {
  const rows = numberRows(cellGridUnlessOversized(args, context, 0));
  if (isSpreadsheetErrorValue(rows)) return rows;
  return tooSmall(rows) ?? rows;
}

const cronbachRows = ({ alpha, lower, upper, n, k }: CronbachFit): CellValue[][] => [
  ["alpha", statisticCell(alpha)],
  ["ci_lower", statisticCell(lower)],
  ["ci_upper", statisticCell(upper)],
  ["n", n],
  ["k", k],
];

// CRONBACH.ALPHA(items, [confidence], [detail])
const cronbachHandler: FunctionHandler = (args, context) => {
  const confidence = optionalNumberArg(args, context, OPTION_AT, DEFAULT_CONFIDENCE);
  if (isSpreadsheetErrorValue(confidence)) return confidence;
  if (!(confidence > 0 && confidence < 1)) return NUM_ERROR;
  const detail = booleanArg(args, context, LAST_AT);
  if (isSpreadsheetErrorValue(detail)) return detail;
  const rows = numberTable(args, context);
  const fit = isSpreadsheetErrorValue(rows) ? rows : cronbachAlpha(rows, confidence);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return detail ? cronbachRows(fit) : statisticCell(fit.alpha);
};

// The type words: the short names, then pingouin's, in the same order.
const ICC_WORDS = [...ICC_TYPES, ...ICC_TYPES.map((type) => ICC_NAMES[type].toLowerCase())];
const ICC_HEADER: CellValue[] = ["Type", "ICC", "F", "df1", "df2", "pval", "CI95 lower", "CI95 upper"];

/** pingouin's table under its header. */
function iccTableCells(rows: number[][]): CellValue[][] {
  const table = iccTable(meanSquares(rows));
  return [
    ICC_HEADER,
    ...ICC_TYPES.map((type) => {
      const { icc, f, df1, df2, pvalue, lower, upper } = table[type];
      return [ICC_NAMES[type], ...[icc, f, df1, df2, pvalue, lower, upper].map(statisticCell)];
    }),
  ];
}

// ICC(data, [type])
const iccHandler: FunctionHandler = (args, context) => {
  const word = wordArg(args, context, OPTION_AT, ICC_WORDS, "");
  if (isSpreadsheetErrorValue(word)) return word;
  const rows = numberTable(args, context);
  if (isSpreadsheetErrorValue(rows)) return rows;
  const squares = meanSquares(rows);
  if (squares.msb === 0 && squares.msw === 0) return DIV_ZERO_ERROR;
  const type: IccType | undefined = ICC_TYPES[ICC_WORDS.indexOf(word) % ICC_TYPES.length];
  return type === undefined ? iccTableCells(rows) : statisticCell(iccCoefficients(squares)[type]);
};

/** The count table: given as counts, or counted from each subject's labels. */
function fleissTable(args: string[], context: FunctionContext, counts: boolean): Read<{ table: number[][]; categories: number }> {
  const grid = cellGridUnlessOversized(args, context, 0);
  if (counts) {
    const rows = countRows(grid);
    return isSpreadsheetErrorValue(rows) ? rows : { table: rows, categories: rows[0]?.length ?? 0 };
  }
  const labels = labelRows(grid);
  if (isSpreadsheetErrorValue(labels)) return labels;
  const table = aggregateRaters(labels);
  return { table, categories: table[0]?.length ?? 0 };
}

// FLEISS.KAPPA(ratings, [method], [counts])
const fleissHandler: FunctionHandler = (args, context) => {
  const method = wordArg(args, context, OPTION_AT, FLEISS_METHODS, "fleiss");
  if (isSpreadsheetErrorValue(method)) return method;
  const counts = booleanArg(args, context, LAST_AT);
  if (isSpreadsheetErrorValue(counts)) return counts;
  const read = fleissTable(args, context, counts);
  if (isSpreadsheetErrorValue(read)) return read;
  const kappa = fleissKappa(read.table, method);
  return isSpreadsheetErrorValue(kappa) ? kappa : statisticCell(kappa);
};

// KRIPPENDORFF.ALPHA(data, [level])
const krippendorffHandler: FunctionHandler = (args, context) => {
  const level = wordArg(args, context, OPTION_AT, KRIPPENDORFF_LEVELS, "nominal");
  if (isSpreadsheetErrorValue(level)) return level;
  const block = cellGridUnlessOversized(args, context, 0);
  const units = unitRatings(block);
  if (isSpreadsheetErrorValue(units)) return units;
  if ((isSparse(block) ? block.columns : (units[0]?.length ?? 0)) < MIN_RATERS) return NA_ERROR;
  if (level !== "nominal" && units.flat().some((rating) => typeof rating === "string")) return VALUE_ERROR;
  const alpha = krippendorffAlpha(units, level);
  return isSpreadsheetErrorValue(alpha) ? alpha : statisticCell(alpha);
};

const kendallRows = ({ w, statistic, df, pvalue }: KendallW): CellValue[][] => [
  ["W", statisticCell(w)],
  ["statistic", statisticCell(statistic)],
  ["df", df],
  ["pvalue", pvalue],
];

// KENDALL.W(data, [detail])
const kendallHandler: FunctionHandler = (args, context) => {
  const detail = booleanArg(args, context, OPTION_AT);
  if (isSpreadsheetErrorValue(detail)) return detail;
  const rows = numberRows(cellGridUnlessOversized(args, context, 0));
  const fit = isSpreadsheetErrorValue(rows) ? rows : kendallW(rows);
  if (isSpreadsheetErrorValue(fit)) return fit;
  return detail ? kendallRows(fit) : statisticCell(fit.w);
};

/** ICC spills its table when no type is written. */
const asksIccTable = (call: string): boolean => parseFunctionArgs(call.slice(call.indexOf("(") + 1, call.lastIndexOf(")"))).length < 2;

const TABLE_NOTE = "rows the subjects, columns the items or raters";
const LISTWISE = "a row with a blank or a cell that is not a number left out";

[
  {
    name: "CRONBACH.ALPHA",
    handler: cronbachHandler,
    minArgs: 1,
    maxArgs: 3,
    ...DETAIL_SPILLS,
    description: `pingouin's cronbach_alpha: k/(k − 1)·(1 − Σ item variances / variance of the total), ${TABLE_NOTE}, ${LISTWISE}; detail TRUE spills alpha, the confidence interval (confidence 0.95 by default) by the F distribution, n and k; fewer than two rows or items #N/A, a total that never varies #DIV/0! (not an Excel function)`,
    examples: ["CRONBACH.ALPHA(B2:K300)", "CRONBACH.ALPHA(B2:K300, 0.9, TRUE)"],
  },
  {
    name: "ICC",
    handler: iccHandler,
    minArgs: 1,
    maxArgs: 2,
    spills: true,
    answersTableFor: asksIccTable,
    description: `pingouin's intraclass_corr, ${TABLE_NOTE}, ${LISTWISE}: type "ICC1", "ICC2", "ICC3", "ICC1k", "ICC2k" or "ICC3k" (or pingouin's "ICC(1,1)", "ICC(A,1)", "ICC(C,1)", "ICC(1,k)", "ICC(A,k)", "ICC(C,k)") answers that coefficient; left out, spills pingouin's table: Type, ICC, F, df1, df2, pval and the 95% interval; fewer than two rows or raters #N/A, a table that never varies #DIV/0! (not an Excel function)`,
    examples: ["ICC(B2:D40)", 'ICC(B2:D40, "ICC2k")'],
  },
  {
    name: "FLEISS.KAPPA",
    handler: fleissHandler,
    minArgs: 1,
    maxArgs: 3,
    description: `statsmodels' fleiss_kappa: the agreement of several raters beyond chance, a label per subject (row) and rater (column), labels counted as aggregate_raters counts them (text alike without regard to case) and a row with a blank left out; counts TRUE reads the subjects × categories counts instead (whole numbers not below 0, #NUM! otherwise; text #VALUE!); method "fleiss" (the default) or "randolph" (chance 1/categories); rows rated by different numbers of raters, or fewer than two, #N/A; chance agreement of 1 #DIV/0! (not an Excel function)`,
    examples: ["FLEISS.KAPPA(B2:F50)", 'FLEISS.KAPPA(B2:D50, "randolph", TRUE)'],
  },
  {
    name: "KRIPPENDORFF.ALPHA",
    handler: krippendorffHandler,
    minArgs: 1,
    maxArgs: 2,
    description: `The krippendorff package's alpha, units in rows and raters in columns (the transpose of its reliability_data), a blank a missing rating: level "nominal" (the default, any labels, text alike without regard to case), "ordinal", "interval" or "ratio" (numbers only, #VALUE! for text); fewer than two raters, or no unit with two ratings, #N/A; a single value throughout #DIV/0! (not an Excel function)`,
    examples: ["KRIPPENDORFF.ALPHA(B2:E30)", 'KRIPPENDORFF.ALPHA(B2:E30, "interval")'],
  },
  {
    name: "KENDALL.W",
    handler: kendallHandler,
    minArgs: 1,
    maxArgs: 2,
    ...DETAIL_SPILLS,
    description: `Kendall's coefficient of concordance W = χ²/(m(n − 1)), χ² scipy's tie-corrected friedmanchisquare with each of the m raters (columns) a block and each of the n objects (rows) a treatment, ${LISTWISE}; detail TRUE spills W, the statistic, df and pvalue; fewer than three objects or two raters #N/A, every rater tying everything #DIV/0! (not an Excel function)`,
    examples: ["KENDALL.W(B2:F12)", "KENDALL.W(B2:F12, TRUE)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
