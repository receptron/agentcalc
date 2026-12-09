/**
 * KRUSKAL.TEST, LEVENE.TEST, BARTLETT.TEST, FISHER.TEST, TTEST.1SAMP and TUKEY.HSD: not Excel or
 * Google Sheets functions; scipy.stats' kruskal, levene, bartlett, fisher_exact, ttest_1samp and
 * tukey_hsd. Each range is read once, blank-aware, numbers only, and the first error cell in
 * argument order is the answer, as ANOVA.TEST reads them. The rules live in group-tests-math.ts,
 * fisher-exact-math.ts and tukey-hsd-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import { numberArg } from "./distribution-args";
import { HYPERGEOMETRIC_COUNT_LIMIT } from "./distribution-domains";
import { FISHER_ALTERNATIVES, fisherExact, type FisherAlternative } from "./fisher-exact-math";
import { bartlett, kruskalWallis, LEVENE_CENTERS, levene, oneSampleT } from "./group-tests-math";
import { overSamples, readRanges } from "./hypothesis-tests";
import { rangeNumbers } from "./statistical";
import { allRead, cellGrid, isLeftOut, isOneValueArgument, type Read } from "./table-args";
import { inReadOrder, readsTableFirst } from "./tableReadOrder";
import { tukeyHsd } from "./tukey-hsd-math";

const MAX_GROUPS = 255;
// Each pair of groups costs a double integral, so TUKEY.HSD's pairs grow with the square of this.
const MAX_TUKEY_GROUPS = 12;
const TWO_TAILS = 2;
const TABLE_SIDE = 2;
const MIN_GROUPS = 2;

/** A word argument at `at` among `words`, in any case; left out (or written empty) it is `fallback`,
 *  an error is the answer, and anything else is #VALUE!. */
export function wordArg<T extends string>(args: string[], context: FunctionContext, at: number, words: readonly T[], fallback: T): Read<T> {
  if (isLeftOut(args, at)) return fallback;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  if (isSpreadsheetErrorValue(value)) return value;
  return (typeof value === "string" ? words.find((word) => word === value.toLowerCase()) : undefined) ?? VALUE_ERROR;
}

/** A single value (not a reference or an array) giving text or an error names the centre; anything
 *  else there is a group, read as every group is. */
function namesCentre(args: string[], context: FunctionContext, at: number): boolean {
  if (isLeftOut(args, at)) return true;
  if (!isOneValueArgument(args[at] ?? "")) return false;
  const value = context.evaluateFormula(requiredArg(context, args, at));
  return typeof value === "string" || isSpreadsheetErrorValue(value);
}

/** LEVENE.TEST(range1, range2, …, [center]): the centre is a last argument past the second. */
const leveneHandler: FunctionHandler = (args, context) => {
  const last = args.length - 1;
  const named = last >= MIN_GROUPS && namesCentre(args, context, last);
  const ranges = readRanges(args, context, named ? last : args.length);
  if (!Array.isArray(ranges)) return ranges;
  const center = named ? wordArg(args, context, last, LEVENE_CENTERS, "median") : "median";
  return isSpreadsheetErrorValue(center) ? center : levene(ranges.map(rangeNumbers), center);
};

/** TTEST.1SAMP(range, mu, [tails]): mu and tails read before the cells when the range is a
 *  reference, as Z.TEST reads x; tails truncated, 1 or 2 (#NUM! otherwise), 2 when left out. */
const oneSampleTHandler: FunctionHandler = (args, context) => {
  const read = inReadOrder(
    readsTableFirst(requiredArg(context, args, 0)),
    () => readRanges(args, context, 1),
    () => allRead([numberArg(args, context, 1), isLeftOut(args, 2) ? TWO_TAILS : numberArg(args, context, 2)]),
  );
  if (isSpreadsheetErrorValue(read)) return read;
  const [[cells = []], [mu = 0, tails = TWO_TAILS]] = read;
  const whole = Math.trunc(tails);
  return whole === 1 || whole === TWO_TAILS ? oneSampleT(rangeNumbers(cells), mu, whole) : NUM_ERROR;
};

/** The four counts of a 2×2 table, row by row: another shape is #N/A, an error cell the answer, a
 *  cell that is not a number #VALUE!, and a count below 0 or not whole, or a total HYPGEOM.DIST
 *  refuses, #NUM!. */
function tableCounts(args: string[], context: FunctionContext): Read<number[]> {
  const grid = cellGrid(args, context, 0);
  const cells = grid.flat();
  const error = cells.find(isSpreadsheetErrorValue);
  if (error) return error;
  if (grid.length !== TABLE_SIDE || grid.some((row) => row.length !== TABLE_SIDE)) return NA_ERROR;
  const counts = cells.filter((cell): cell is number => typeof cell === "number");
  if (counts.length !== cells.length) return VALUE_ERROR;
  const total = counts.reduce((sum, count) => sum + count, 0);
  return counts.every((count) => count >= 0 && Number.isInteger(count)) && total < HYPERGEOMETRIC_COUNT_LIMIT ? counts : NUM_ERROR;
}

const fisherHandler: FunctionHandler = (args, context) => {
  const counts = tableCounts(args, context);
  if (isSpreadsheetErrorValue(counts)) return counts;
  const alternative = wordArg<FisherAlternative>(args, context, 1, FISHER_ALTERNATIVES, "two-sided");
  return isSpreadsheetErrorValue(alternative) ? alternative : fisherExact(counts, alternative);
};

const GROUP_TESTS = [
  {
    name: "KRUSKAL.TEST",
    handler: overSamples((args) => args.length, kruskalWallis),
    minArgs: 2,
    maxArgs: MAX_GROUPS,
    description:
      "Returns the p value of the Kruskal-Wallis H test that two or more groups come from the same distribution, as scipy.stats.kruskal (not an Excel function)",
    examples: ["KRUSKAL.TEST(A2:A20, B2:B20, C2:C20)"],
  },
  {
    name: "LEVENE.TEST",
    handler: leveneHandler,
    minArgs: 2,
    maxArgs: MAX_GROUPS + 1,
    description:
      'Returns the p value of Levene\'s test that two or more groups have equal variances, centred on each group\'s "median" (the default), "mean" or "trimmed" mean, as scipy.stats.levene (not an Excel function)',
    examples: ["LEVENE.TEST(A2:A20, B2:B20, C2:C20)", 'LEVENE.TEST(A2:A20, B2:B20, "mean")'],
  },
  {
    name: "BARTLETT.TEST",
    handler: overSamples((args) => args.length, bartlett),
    minArgs: 2,
    maxArgs: MAX_GROUPS,
    description: "Returns the p value of Bartlett's test that two or more normal groups have equal variances, as scipy.stats.bartlett (not an Excel function)",
    examples: ["BARTLETT.TEST(A2:A20, B2:B20, C2:C20)"],
  },
  {
    name: "FISHER.TEST",
    handler: fisherHandler,
    minArgs: 1,
    maxArgs: 2,
    description:
      'Returns the p value of Fisher\'s exact test of a 2x2 table of counts, "two-sided" (the default), "less" or "greater", as scipy.stats.fisher_exact (not an Excel function)',
    examples: ["FISHER.TEST(B2:C3)", 'FISHER.TEST(B2:C3, "greater")'],
  },
  {
    name: "TTEST.1SAMP",
    handler: oneSampleTHandler,
    minArgs: 2,
    maxArgs: 3,
    description:
      "Returns the p value of a one-sample t-test that the mean of a range is mu, two-tailed unless tails is 1, as scipy.stats.ttest_1samp (not an Excel function)",
    examples: ["TTEST.1SAMP(A2:A20, 5)", "TTEST.1SAMP(A2:A20, 5, 1)"],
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
