/**
 * NORMAL.TEST, SKEW.TEST, KURT.TEST, FLIGNER.TEST, MOOD.TEST, ANSARI.TEST, BRUNNERMUNZEL.TEST,
 * COCHRANQ.TEST, TREND.TEST and MANTELHAENSZEL.TEST: not Excel or Google Sheets functions; scipy.stats'
 * normaltest, skewtest, kurtosistest, fligner, mood, ansari and brunnermunzel, and statsmodels'
 * cochrans_q, Table.test_ordinal_association and StratifiedTable. Samples are read as their siblings
 * read them (LEVENE.TEST, MANNWHITNEY.TEST), tables as FISHER.TEST reads its table. The rules live in
 * dagostino-math.ts, scale-tests-math.ts, brunner-munzel-math.ts and table-association-tests-math.ts.
 */

import { functionRegistry, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { SparseGrid } from "../sparseCells";
import type { CellValue } from "../types";
import { brunnerMunzel } from "./brunner-munzel-math";
import { blockFirstError, isSparse, type BlockShape } from "./cellBlock";
import { anyShape, countTable, oversizedCounts } from "./countTables";
import { kurtosisTest, normalTest, skewTest } from "./dagostino-math";
import type { FisherAlternative } from "./fisher-exact-math";
import { LEVENE_CENTERS } from "./group-tests-math";
import { readRanges, twoSampleTest } from "./hypothesis-tests";
import { ansari, fligner, mood } from "./scale-tests-math";
import { rangeNumbers } from "./statistical";
import { cochranQ, mantelHaenszel, trendTest } from "./table-association-tests-math";
import { booleanArg, cellGridUnlessOversized, isLeftOut, type Read } from "./table-args";
import { overGroupsWithWord, withDetailFlag } from "./trailingWord";
import { DETAIL_SPILLS, testOptions } from "./testArgs";
import { testAnswer, type TestOutcome } from "./testResult";

const MAX_GROUPS = 255;
const STRATUM_COUNTS = 4;
const isStrata = ({ height, width, even }: BlockShape): boolean => height > 0 && width === STRATUM_COUNTS && even;

// NORMAL.TEST(range, [detail])
const normalHandler: FunctionHandler = (args, context) => {
  const ranges = readRanges(args, context, 1);
  if (!Array.isArray(ranges)) return ranges;
  const detail = booleanArg(args, context, 1);
  return isSpreadsheetErrorValue(detail) ? detail : testAnswer(normalTest(rangeNumbers(ranges[0] ?? [])), detail);
};

/** (range, [alternative], [detail]): a one-sample test with scipy's alternative. */
const oneSampleTest =
  (rule: (values: number[], alternative: FisherAlternative) => TestOutcome): FunctionHandler =>
  (args, context) => {
    const ranges = readRanges(args, context, 1);
    if (!Array.isArray(ranges)) return ranges;
    const options = testOptions(args, context, 1);
    return isSpreadsheetErrorValue(options) ? options : testAnswer(rule(rangeNumbers(ranges[0] ?? []), options.alternative), options.detail);
  };

/** (table, [detail]) over a table of numbers. */
const tableTest =
  (rule: (table: number[][]) => TestOutcome): FunctionHandler =>
  (args, context) => {
    const table = countTable(args, context, 0, { whole: false, fits: anyShape });
    if (isSpreadsheetErrorValue(table)) return table;
    const detail = booleanArg(args, context, 1);
    return isSpreadsheetErrorValue(detail) ? detail : testAnswer(rule(table), detail);
  };

/** TREND.TEST's column scores: left out, null; one per column, as numbers (#N/A for another count). */
function scoresArg(args: string[], context: FunctionContext, columns: number): Read<number[] | null> {
  if (isLeftOut(args, 1)) return null;
  const block = cellGridUnlessOversized(args, context, 1);
  return isSparse(block) ? (blockFirstError(block) ?? oversizedScores(block)) : laidOutScores(block.flat(), columns);
}

/** Scores too many for any table's columns: #VALUE! for a blank place or a cell that is not a number first. */
const oversizedScores = (block: SparseGrid): SpreadsheetError => (oversizedCounts(block) === VALUE_ERROR ? VALUE_ERROR : NA_ERROR);

function laidOutScores(cells: CellValue[], columns: number): Read<number[]> {
  const failed = cells.find(isSpreadsheetErrorValue);
  if (failed) return failed;
  const scores = cells.filter((cell): cell is number => typeof cell === "number");
  if (scores.length !== cells.length) return VALUE_ERROR;
  return scores.length === columns ? scores : NA_ERROR;
}

// TREND.TEST(table, [scores], [detail])
const trendHandler: FunctionHandler = (args, context) => {
  const table = countTable(args, context, 0, { whole: false, fits: anyShape });
  if (isSpreadsheetErrorValue(table)) return table;
  const scores = scoresArg(args, context, table[0]?.length ?? 0);
  if (isSpreadsheetErrorValue(scores)) return scores;
  const detail = booleanArg(args, context, 2);
  return isSpreadsheetErrorValue(detail) ? detail : testAnswer(trendTest(table, scores), detail);
};

// MANTELHAENSZEL.TEST(tables, [correction])
const mantelHaenszelHandler: FunctionHandler = (args, context) => {
  const strata = countTable(args, context, 0, { whole: false, fits: isStrata });
  if (isSpreadsheetErrorValue(strata)) return strata;
  const correction = booleanArg(args, context, 1);
  return isSpreadsheetErrorValue(correction) ? correction : mantelHaenszel(strata, correction);
};

const ALTERNATIVE_TEXT = '"two-sided" (the default), "less" or "greater"';

[
  {
    name: "NORMAL.TEST",
    ...DETAIL_SPILLS,
    handler: normalHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      "Returns the p value of D'Agostino and Pearson's K² test that a sample comes from a normal distribution; fewer than 8 values is #N/A; detail TRUE spills K² and the p value, as scipy.stats.normaltest (not an Excel function)",
    examples: ["NORMAL.TEST(B2:B500)", "NORMAL.TEST(B2:B500, TRUE)"],
  },
  {
    name: "SKEW.TEST",
    ...DETAIL_SPILLS,
    handler: oneSampleTest(skewTest),
    minArgs: 1,
    maxArgs: 3,
    description: `Returns the p value of D'Agostino's test that a sample's skewness is a normal distribution's, ${ALTERNATIVE_TEXT}; fewer than 8 values is #N/A; detail TRUE spills z and the p value, as scipy.stats.skewtest (not an Excel function)`,
    examples: ["SKEW.TEST(B2:B500)", 'SKEW.TEST(B2:B500, "greater", TRUE)'],
  },
  {
    name: "KURT.TEST",
    ...DETAIL_SPILLS,
    handler: oneSampleTest(kurtosisTest),
    minArgs: 1,
    maxArgs: 3,
    description: `Returns the p value of Anscombe and Glynn's test that a sample's kurtosis is a normal distribution's, ${ALTERNATIVE_TEXT}; fewer than 5 values is #N/A; detail TRUE spills z and the p value, as scipy.stats.kurtosistest (not an Excel function)`,
    examples: ["KURT.TEST(B2:B500)", 'KURT.TEST(B2:B500, "less", TRUE)'],
  },
  {
    name: "FLIGNER.TEST",
    ...DETAIL_SPILLS,
    handler: withDetailFlag((detail) => overGroupsWithWord(LEVENE_CENTERS, "median", (groups, center) => testAnswer(fligner(groups, center), detail))),
    minArgs: 2,
    maxArgs: MAX_GROUPS + 2,
    description:
      'Returns the p value of the Fligner-Killeen test that two or more groups have equal variances, centred on each group\'s "median" (the default), "mean" or "trimmed" mean; a last TRUE spills the statistic and the p value, as scipy.stats.fligner (not an Excel function)',
    examples: ["FLIGNER.TEST(A2:A20, B2:B20, C2:C20)", 'FLIGNER.TEST(A2:A20, B2:B20, "mean", TRUE)'],
  },
  {
    name: "MOOD.TEST",
    ...DETAIL_SPILLS,
    handler: twoSampleTest(mood),
    minArgs: 2,
    maxArgs: 4,
    description: `Returns the p value of Mood's squared-rank test that two samples have the same scale, ${ALTERNATIVE_TEXT}; detail TRUE spills z and the p value, as scipy.stats.mood (not an Excel function)`,
    examples: ["MOOD.TEST(A2:A20, B2:B20)", 'MOOD.TEST(A2:A20, B2:B20, "greater", TRUE)'],
  },
  {
    name: "ANSARI.TEST",
    ...DETAIL_SPILLS,
    handler: twoSampleTest(ansari),
    minArgs: 2,
    maxArgs: 4,
    description: `Returns the p value of the Ansari-Bradley test that two samples have the same scale, ${ALTERNATIVE_TEXT}, exact while both have fewer than 55 values and none tie; detail TRUE spills AB and the p value, as scipy.stats.ansari (not an Excel function)`,
    examples: ["ANSARI.TEST(A2:A20, B2:B20)", 'ANSARI.TEST(A2:A20, B2:B20, "less", TRUE)'],
  },
  {
    name: "BRUNNERMUNZEL.TEST",
    ...DETAIL_SPILLS,
    handler: twoSampleTest(brunnerMunzel),
    minArgs: 2,
    maxArgs: 4,
    description: `Returns the p value of the Brunner-Munzel test that a value of one sample is as likely to exceed one of the other as to fall below it, ${ALTERNATIVE_TEXT}; detail TRUE spills the statistic and the p value, as scipy.stats.brunnermunzel (not an Excel function)`,
    examples: ["BRUNNERMUNZEL.TEST(A2:A20, B2:B20)", 'BRUNNERMUNZEL.TEST(A2:A20, B2:B20, "less", TRUE)'],
  },
  {
    name: "COCHRANQ.TEST",
    ...DETAIL_SPILLS,
    handler: tableTest(cochranQ),
    minArgs: 1,
    maxArgs: 2,
    description:
      "Returns the p value of Cochran's Q test that several treatments of the same subjects (one row per subject, one column per treatment, a success the table's largest value) succeed equally often; detail TRUE spills Q, the p value and df, as statsmodels' cochrans_q (not an Excel function)",
    examples: ["COCHRANQ.TEST(B2:D30)", "COCHRANQ.TEST(B2:D30, TRUE)"],
  },
  {
    name: "TREND.TEST",
    ...DETAIL_SPILLS,
    handler: trendHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      "Returns the two-sided p value of the linear-by-linear association test of a table of counts, rows scored 0, 1, … and columns by scores (0, 1, … when left out) — the Cochran-Armitage trend test of a 2×k table; detail TRUE spills z and the p value, as statsmodels' Table.test_ordinal_association (not an Excel function)",
    examples: ["TREND.TEST(B2:E3)", "TREND.TEST(B2:E3, B1:E1, TRUE)"],
  },
  {
    name: "MANTELHAENSZEL.TEST",
    handler: mantelHaenszelHandler,
    minArgs: 1,
    maxArgs: 2,
    spills: true,
    description:
      "The Mantel-Haenszel test of stratified 2×2 tables, one row per stratum holding its counts a, b, c, d row by row: the pooled odds ratio, the statistic and p value of the test that it is 1 (with the continuity correction when correction is TRUE), and Breslow-Day's statistic and p value that every stratum shares it, as statsmodels' StratifiedTable; spills (not an Excel function)",
    examples: ["MANTELHAENSZEL.TEST(A2:D10)", "MANTELHAENSZEL.TEST(A2:D10, TRUE)"],
  },
].forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
