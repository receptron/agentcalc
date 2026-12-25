/**
 * GAMESHOWELL.TEST, DUNNETT.TEST, DUNN.TEST, CONOVER.TEST and NEMENYI.TEST: not Excel or Google Sheets
 * functions; the pairwise follow-ups of ANOVA.TEST, KRUSKAL.TEST and FRIEDMAN.TEST, as pingouin's
 * pairwise_gameshowell, scipy's dunnett and scikit-posthocs' posthoc_dunn, posthoc_conover and
 * posthoc_nemenyi_friedman.
 * The groups are one range each, read as TUKEY.HSD reads them; NEMENYI.TEST's are matched by position,
 * as FRIEDMAN.TEST's. The rules live in games-howell-math.ts, dunnett-math.ts, rank-posthoc-math.ts and
 * nemenyi-math.ts.
 */

import { functionRegistry, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue } from "../spreadsheet-errors";
import { DUNNETT_ALTERNATIVES, dunnett } from "./dunnett-math";
import { gamesHowell } from "./games-howell-math";
import { overSamples } from "./hypothesis-tests";
import { readSides } from "./pairSides";
import { nemenyi } from "./nemenyi-math";
import { blocksOf } from "./normality-tests";
import { ADJUST_METHOD_NAMES, adjustMethod } from "./padjust-math";
import { conover, dunn } from "./rank-posthoc-math";
import { overGroupsWithWord } from "./trailingWord";

// Each pair costs a double integral (the studentized range with finite df), as TUKEY.HSD's does.
const MAX_GAMES_HOWELL_GROUPS = 12;
// The control and the treatments: each treatment's p, and each step to the critical value, is a double
// integral with every treatment inside.
const MAX_DUNNETT_GROUPS = 12;
// Each pair costs one integral (infinite df), so more treatments fit in the same time.
const MAX_NEMENYI_TREATMENTS = 26;
const MAX_GROUPS = 255;
const NO_ADJUSTMENT = "none";
const ADJUSTMENTS = [NO_ADJUSTMENT, ...ADJUST_METHOD_NAMES];

/** (range1, range2, …, [p_adjust]): "none" (the default) or one of PADJUST's p-value adjustments, not its local FDR. */
const rankTest = (rule: typeof dunn): FunctionHandler =>
  overGroupsWithWord(ADJUSTMENTS, NO_ADJUSTMENT, (groups, word) => rule(groups, word === NO_ADJUSTMENT ? null : adjustMethod(word)));

/** (control, treatment1, …, [alternative]): more groups than MAX_DUNNETT_GROUPS is #VALUE!, decided before
 *  the handler reads any range, so neither a large range nor an error cell in one comes first. */
const dunnettHandler = overGroupsWithWord(DUNNETT_ALTERNATIVES, "two-sided", dunnett, MAX_DUNNETT_GROUPS);

const nemenyiHandler: FunctionHandler = (args, context) => {
  const sides = readSides(args, context, args.length);
  if (isSpreadsheetErrorValue(sides)) return sides;
  const blocks = blocksOf(sides);
  return isSpreadsheetErrorValue(blocks) ? blocks : nemenyi(blocks);
};

const ADJUST_NOTE =
  'p_adjust "none" (the default, as scikit-posthocs) or one of PADJUST\'s p-value adjustments ("holm", "bonferroni", "bh", …; not its local FDR), applied over the pairs';

const POSTHOC_TESTS = [
  {
    name: "GAMESHOWELL.TEST",
    handler: overSamples((args) => args.length, gamesHowell),
    minArgs: 2,
    maxArgs: MAX_GAMES_HOWELL_GROUPS,
    description:
      "The Games-Howell test of every pair of groups, which does not assume equal variances: A, B, mean_A, mean_B, diff (mean_A less mean_B), se, T, Welch's df and pval, as pingouin's pairwise_gameshowell; spills (not an Excel function)",
    examples: ["GAMESHOWELL.TEST(A2:A20, B2:B20, C2:C20)"],
  },
  {
    name: "DUNNETT.TEST",
    handler: dunnettHandler,
    minArgs: 2,
    // No maxArgs: the handler refuses past MAX_DUNNETT_GROUPS, so that every count of groups past it is #VALUE!.
    description:
      'Dunnett\'s test of each treatment against a control (the first range): group (the control is 1), diff (the treatment\'s mean less the control\'s), statistic, pval and the 95% simultaneous interval lower, upper (the side a one-sided test leaves open blank), at most 12 groups, as scipy\'s dunnett, its p value integrated deterministically; alternative "two-sided" (the default), "less" or "greater"; spills (not an Excel function)',
    examples: ["DUNNETT.TEST(A2:A20, B2:B20, C2:C20)", 'DUNNETT.TEST(A2:A20, B2:B20, C2:C20, "greater")'],
  },
  {
    name: "DUNN.TEST",
    handler: rankTest(dunn),
    minArgs: 2,
    maxArgs: MAX_GROUPS + 1,
    description: `Dunn's test of every pair of groups after a Kruskal-Wallis test: group1, group2, diff (the mean rank of group1 less group2's), z and pval, as scikit-posthocs' posthoc_dunn; ${ADJUST_NOTE}; spills (not an Excel function)`,
    examples: ["DUNN.TEST(A2:A20, B2:B20, C2:C20)", 'DUNN.TEST(A2:A20, B2:B20, C2:C20, "holm")'],
  },
  {
    name: "CONOVER.TEST",
    handler: rankTest(conover),
    minArgs: 2,
    maxArgs: MAX_GROUPS + 1,
    description: `Conover's test of every pair of groups after a Kruskal-Wallis test: group1, group2, diff (the mean rank of group1 less group2's), t and pval, as scikit-posthocs' posthoc_conover; ${ADJUST_NOTE}; spills (not an Excel function)`,
    examples: ["CONOVER.TEST(A2:A20, B2:B20, C2:C20)", 'CONOVER.TEST(A2:A20, B2:B20, C2:C20, "bh")'],
  },
  {
    name: "NEMENYI.TEST",
    handler: nemenyiHandler,
    minArgs: 2,
    maxArgs: MAX_NEMENYI_TREATMENTS,
    description:
      "The Nemenyi test of every pair of related samples after a Friedman test (one range per treatment, matched by position): group1, group2, diff (the mean rank of group1 less group2's), q and pval, as scikit-posthocs' posthoc_nemenyi_friedman; spills (not an Excel function)",
    examples: ["NEMENYI.TEST(B2:B20, C2:C20, D2:D20)"],
  },
];

POSTHOC_TESTS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical", spills: true }));
