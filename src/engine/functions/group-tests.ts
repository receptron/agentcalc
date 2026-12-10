/**
 * KRUSKAL.TEST, LEVENE.TEST, BARTLETT.TEST, FISHER.TEST, TTEST.1SAMP and TUKEY.HSD: not Excel or
 * Google Sheets functions; scipy.stats' kruskal, levene, bartlett, fisher_exact, ttest_1samp and
 * tukey_hsd. Each range is read once, blank-aware, numbers only, and the first error cell in
 * argument order is the answer, as ANOVA.TEST reads them. Each test but TUKEY.HSD takes a last flag
 * that spills its statistic beside the p value (testResult.ts). The rules live in group-tests-math.ts,
 * fisher-exact-math.ts and tukey-hsd-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../spreadsheet-errors";
import { countTable, isTwoByTwo } from "./countTables";
import { numberArg } from "./distribution-args";
import { HYPERGEOMETRIC_COUNT_LIMIT } from "./distribution-domains";
import { fisherTest, type FisherAlternative } from "./fisher-exact-math";
import { bartlett, kruskalWallis, LEVENE_CENTERS, levene, oneSampleT } from "./group-tests-math";
import { overSamples, readRanges } from "./hypothesis-tests";
import { rangeNumbers } from "./statistical";
import { booleanArg, isLeftOut, type Read } from "./table-args";
import { overGroupsWithWord, withDetailFlag } from "./trailingWord";
import { inReadOrder, readsTableFirst } from "./tableReadOrder";
import { DETAIL_SPILLS, tailsArg, testOptions } from "./testArgs";
import { testAnswer, type TestOutcome } from "./testResult";
import { tailOf } from "./tTails";
import { tukeyHsd } from "./tukey-hsd-math";

const MAX_GROUPS = 255;
// Each pair of groups costs a double integral, so TUKEY.HSD's pairs grow with the square of this.
const MAX_TUKEY_GROUPS = 12;
const TWO_TAILS = 2;

/** mu, then tails (2 when left out), the first error between them the answer. */
function muAndTails(args: string[], context: FunctionContext): Read<[number, number | FisherAlternative]> {
  const mu = numberArg(args, context, 1);
  const tails = isLeftOut(args, 2) ? TWO_TAILS : tailsArg(args, context, 2);
  if (isSpreadsheetErrorValue(mu)) return mu;
  return isSpreadsheetErrorValue(tails) ? tails : [mu, tails];
}

/** TTEST.1SAMP(range, mu, [tails], [detail]): mu and tails read before the cells when the range is a
 *  reference, as Z.TEST reads x; tails 1 or 2 once truncated, or one of scipy's alternatives (#NUM!
 *  otherwise); then the detail flag. */
const oneSampleTHandler: FunctionHandler = (args, context) => {
  const read = inReadOrder(
    readsTableFirst(requiredArg(context, args, 0)),
    () => readRanges(args, context, 1),
    () => muAndTails(args, context),
  );
  if (isSpreadsheetErrorValue(read)) return read;
  const [[cells = []], [mu, tails]] = read;
  const tail = tailOf(tails);
  const detail = booleanArg(args, context, 3);
  if (tail === null || isSpreadsheetErrorValue(detail)) return tail === null ? NUM_ERROR : detail;
  return testAnswer(oneSampleT(rangeNumbers(cells), mu, tail), detail);
};

/** The four counts of a 2×2 table, row by row, read as countTables.ts reads them; a total
 *  HYPGEOM.DIST refuses is #NUM!. */
function tableCounts(args: string[], context: FunctionContext): Read<number[]> {
  const table = countTable(args, context, 0, { whole: true, fits: isTwoByTwo });
  if (isSpreadsheetErrorValue(table)) return table;
  const counts = table.flat();
  return counts.reduce((sum, count) => sum + count, 0) < HYPERGEOMETRIC_COUNT_LIMIT ? counts : NUM_ERROR;
}

const fisherHandler: FunctionHandler = (args, context) => {
  const counts = tableCounts(args, context);
  if (isSpreadsheetErrorValue(counts)) return counts;
  const options = testOptions(args, context, 1);
  return isSpreadsheetErrorValue(options) ? options : testAnswer(fisherTest(counts, options.alternative), options.detail);
};

/** (range1, range2, …, [detail]): a test over every range given. */
const overGroups = (rule: (groups: number[][]) => TestOutcome): FunctionHandler =>
  withDetailFlag((detail) =>
    overSamples(
      (args) => args.length,
      (groups) => testAnswer(rule(groups), detail),
    ),
  );

const GROUP_TESTS = [
  {
    name: "KRUSKAL.TEST",
    ...DETAIL_SPILLS,
    handler: overGroups(kruskalWallis),
    minArgs: 2,
    maxArgs: MAX_GROUPS + 1,
    description:
      "Returns the p value of the Kruskal-Wallis H test that two or more groups come from the same distribution; a last TRUE spills the statistic H and the p value, as scipy.stats.kruskal (not an Excel function)",
    examples: ["KRUSKAL.TEST(A2:A20, B2:B20, C2:C20)", "KRUSKAL.TEST(A2:A20, B2:B20, C2:C20, TRUE)"],
  },
  {
    name: "LEVENE.TEST",
    ...DETAIL_SPILLS,
    handler: withDetailFlag((detail) => overGroupsWithWord(LEVENE_CENTERS, "median", (groups, center) => testAnswer(levene(groups, center), detail))),
    minArgs: 2,
    maxArgs: MAX_GROUPS + 2,
    description:
      'Returns the p value of Levene\'s test that two or more groups have equal variances, centred on each group\'s "median" (the default), "mean" or "trimmed" mean; a last TRUE spills the statistic and the p value, as scipy.stats.levene (not an Excel function)',
    examples: ["LEVENE.TEST(A2:A20, B2:B20, C2:C20)", 'LEVENE.TEST(A2:A20, B2:B20, "mean", TRUE)'],
  },
  {
    name: "BARTLETT.TEST",
    ...DETAIL_SPILLS,
    handler: overGroups(bartlett),
    minArgs: 2,
    maxArgs: MAX_GROUPS + 1,
    description:
      "Returns the p value of Bartlett's test that two or more normal groups have equal variances; a last TRUE spills the statistic and the p value, as scipy.stats.bartlett (not an Excel function)",
    examples: ["BARTLETT.TEST(A2:A20, B2:B20, C2:C20)", "BARTLETT.TEST(A2:A20, B2:B20, TRUE)"],
  },
  {
    name: "FISHER.TEST",
    ...DETAIL_SPILLS,
    handler: fisherHandler,
    minArgs: 1,
    maxArgs: 3,
    description:
      'Returns the p value of Fisher\'s exact test of a 2x2 table of counts, "two-sided" (the default), "less" or "greater"; detail TRUE spills the sample odds ratio and the p value, as scipy.stats.fisher_exact (not an Excel function)',
    examples: ["FISHER.TEST(B2:C3)", 'FISHER.TEST(B2:C3, "greater", TRUE)'],
  },
  {
    name: "TTEST.1SAMP",
    ...DETAIL_SPILLS,
    handler: oneSampleTHandler,
    minArgs: 2,
    maxArgs: 4,
    description:
      'Returns the p value of a one-sample t-test that the mean of a range is mu, two-tailed unless tails is 1 or scipy\'s "less" or "greater"; detail TRUE spills t, the p value and df, as scipy.stats.ttest_1samp (not an Excel function)',
    examples: ["TTEST.1SAMP(A2:A20, 5)", "TTEST.1SAMP(A2:A20, 5, 1)", 'TTEST.1SAMP(A2:A20, 5, "greater", TRUE)'],
  },
  {
    name: "TUKEY.HSD",
    handler: overSamples((args) => args.length, tukeyHsd),
    minArgs: 2,
    maxArgs: MAX_TUKEY_GROUPS,
    spills: true,
    description:
      "Tukey's HSD test of every pair of groups: group1, group2, meandiff (group2 less group1), p-adj, the 95% interval and reject, as statsmodels' pairwise_tukeyhsd; spills (not an Excel function)",
    examples: ["TUKEY.HSD(A2:A20, B2:B20, C2:C20)"],
  },
];

GROUP_TESTS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
