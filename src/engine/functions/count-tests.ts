/**
 * CHISQ.CONTINGENCY, CRAMERS.V, PROPORTIONS.ZTEST and MCNEMAR.TEST: not Excel or Google Sheets
 * functions; scipy.stats' chi2_contingency and contingency.association(method="cramer"), and
 * statsmodels' proportions_ztest and mcnemar, each with its reference's defaults. A table is read as
 * FISHER.TEST reads its table (countTables.ts); the rules live in contingency-math.ts and
 * proportion-tests-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { chiSquareContingency, contingencySummary, cramersV } from "./contingency-math";
import { residualBlocks } from "./contingency-residuals-math";
import { anyShape, countTable, isTwoByTwo } from "./countTables";
import { FISHER_ALTERNATIVES, type FisherAlternative } from "./fisher-exact-math";
import { divergenceTerm, LAMBDA_WORDS } from "./power-divergence-math";
import { mcnemar, proportionsZTest } from "./proportion-tests-math";
import type { CellValue } from "../types";
import { allRead, booleanArg, cellGridUnlessOversized, type Read } from "./table-args";
import { blockFirstError, isSparse } from "./cellBlock";
import { statisticCell } from "./testResult";
import { wordArg } from "./wordArg";

const SAMPLES = 2;
const [LAMBDA_AT, RESIDUALS_AT] = [2, 3];
// statsmodels' words for the one-sided alternatives, read as FISHER.TEST's.
const STATSMODELS_ALTERNATIVES: Record<string, FisherAlternative> = { smaller: "less", larger: "greater" };
const ALTERNATIVE_WORDS = [...FISHER_ALTERNATIVES, ...Object.keys(STATSMODELS_ALTERNATIVES)];

/** A table of counts and a flag after it: `whole` counts as scipy's association requires them. */
function tableAndFlag(args: string[], context: FunctionContext, whole: boolean, fallback: boolean): Read<[number[][], boolean]> {
  const table = countTable(args, context, 0, { whole, fits: anyShape });
  if (isSpreadsheetErrorValue(table)) return table;
  const correction = booleanArg(args, context, 1, fallback);
  return isSpreadsheetErrorValue(correction) ? correction : [table, correction];
}

// CHISQ.CONTINGENCY(observed, [correction], [lambda_], [residuals]): Yates' correction on by default and
// Pearson's statistic, as scipy; residuals TRUE adds statsmodels' residual blocks under the expected counts.
const contingencyHandler: FunctionHandler = (args, context) => {
  const read = tableAndFlag(args, context, false, true);
  if (isSpreadsheetErrorValue(read)) return read;
  const lambda = wordArg(args, context, LAMBDA_AT, LAMBDA_WORDS, "pearson");
  if (isSpreadsheetErrorValue(lambda)) return lambda;
  const residuals = booleanArg(args, context, RESIDUALS_AT);
  if (isSpreadsheetErrorValue(residuals)) return residuals;
  const [observed, correction] = read;
  const test = chiSquareContingency(observed, correction, divergenceTerm(lambda));
  if (isSpreadsheetErrorValue(test)) return test;
  return contingencySummary(test, residuals ? residualBlocks(observed, test.expected, statisticCell) : []);
};

// CRAMERS.V(observed, [correction]): uncorrected by default, as scipy's association.
const cramersVHandler: FunctionHandler = (args, context) => {
  const read = tableAndFlag(args, context, true, false);
  return isSpreadsheetErrorValue(read) ? read : cramersV(...read);
};

/** Two numbers, one per sample: an error cell is the answer, another count of cells #N/A, a cell that
 *  is not a number #VALUE!. */
function twoNumbers(args: string[], context: FunctionContext, index: number): Read<number[]> {
  const block = cellGridUnlessOversized(args, context, index);
  return isSparse(block) ? (blockFirstError(block) ?? NA_ERROR) : laidOutNumbers(block.flat());
}

function laidOutNumbers(cells: CellValue[]): Read<number[]> {
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  if (cells.length !== SAMPLES) return NA_ERROR;
  const numbers = cells.filter((cell): cell is number => typeof cell === "number");
  return numbers.length === SAMPLES ? numbers : VALUE_ERROR;
}

// PROPORTIONS.ZTEST(successes, trials, [alternative])
const proportionsHandler: FunctionHandler = (args, context) => {
  const counts = allRead([twoNumbers(args, context, 0), twoNumbers(args, context, 1)]);
  if (isSpreadsheetErrorValue(counts)) return counts;
  const word = wordArg(args, context, 2, ALTERNATIVE_WORDS, "two-sided");
  if (isSpreadsheetErrorValue(word)) return word;
  const alternative = STATSMODELS_ALTERNATIVES[word] ?? FISHER_ALTERNATIVES.find((known) => known === word) ?? "two-sided";
  const [successes = [], trials = []] = counts;
  return proportionsZTest(successes, trials, alternative);
};

// MCNEMAR.TEST(table, [exact], [correction]): both on by default, as statsmodels.
const mcnemarHandler: FunctionHandler = (args, context) => {
  const table = countTable(args, context, 0, { whole: true, fits: isTwoByTwo });
  if (isSpreadsheetErrorValue(table)) return table;
  const flags = allRead([booleanArg(args, context, 1, true), booleanArg(args, context, 2, true)]);
  if (isSpreadsheetErrorValue(flags)) return flags;
  const [exact = true, correction = true] = flags;
  return mcnemar(table.flat(), { exact, correction });
};

[
  {
    name: "CHISQ.CONTINGENCY",
    handler: contingencyHandler,
    minArgs: 1,
    maxArgs: 4,
    spills: true,
    description:
      'Pearson\'s chi-square test of independence on a table of counts, as scipy.stats.chi2_contingency: statistic, pvalue and dof, then the expected counts; Yates\' correction on a 2x2 table unless correction is FALSE; lambda_ "log-likelihood" (the G-test), "freeman-tukey", "mod-log-likelihood", "neyman" or "cressie-read" picks another power divergence ("pearson" is the default); residuals TRUE adds the Pearson and adjusted residuals as statsmodels\' Table; spills (not an Excel function)',
    examples: [
      "CHISQ.CONTINGENCY(B2:D4)",
      "CHISQ.CONTINGENCY(B2:C3, FALSE)",
      'CHISQ.CONTINGENCY(B2:D4, TRUE, "log-likelihood")',
      "CHISQ.CONTINGENCY(B2:D4, , , TRUE)",
    ],
  },
  {
    name: "CRAMERS.V",
    handler: cramersVHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Returns Cramér's V, the strength of association in a table of counts from 0 to 1, as scipy.stats.contingency.association (not an Excel function)",
    examples: ["CRAMERS.V(B2:D4)"],
  },
  {
    name: "PROPORTIONS.ZTEST",
    handler: proportionsHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      'Returns the p value of the z-test that two proportions are equal, from two success counts and two trial counts, "two-sided" (the default), "less" or "greater", as statsmodels\' proportions_ztest (not an Excel function)',
    examples: ["PROPORTIONS.ZTEST(B2:B3, C2:C3)", 'PROPORTIONS.ZTEST({120,150}, {1000,1000}, "less")'],
  },
  {
    name: "MCNEMAR.TEST",
    handler: mcnemarHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Returns the p value of McNemar's test of a paired 2x2 table of counts, exact (binomial) unless exact is FALSE, then with the continuity correction unless correction is FALSE, as statsmodels' mcnemar (not an Excel function)",
    examples: ["MCNEMAR.TEST(B2:C3)", "MCNEMAR.TEST(B2:C3, FALSE)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
