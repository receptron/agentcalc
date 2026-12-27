/**
 * ANOVA.TEST, ANOVA.TABLE and ANOVA2: not Excel functions; the one-way p value, and the tables
 * Excel's Analysis ToolPak writes for "Anova: Single Factor" and the two-factor tools, as
 * statsmodels' anova_lm answers them. A last "welch" asks for Welch's test, as
 * scipy.stats.f_oneway(equal_var=False), and ANOVA.TEST's last TRUE spills F beside the p value. The
 * rules live in anova-math.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue, FormulaValue } from "../types";
import { isNumberRow } from "./countTables";
import { isSparse, storedNumberTableRefusal } from "./cellBlock";
import { oneWayTable, twoFactorTable, welchAnova, welchTable } from "./anova-math";
import { oneWayAnovaTest } from "./hypothesis-tests-math";
import { booleanArg, cellGridUnlessOversized, optionalNumberArg, type Read } from "./table-args";
import { inReadOrder, readsTableFirst } from "./tableReadOrder";
import { overGroupsWithWord, withDetailFlag } from "./trailingWord";
import { DETAIL_SPILLS } from "./testArgs";
import { testAnswer, type TestOutcome } from "./testResult";

const MAX_GROUPS = 255;
const EFFECT_SIZES_AT = 2;

type AnovaMethod = "classic" | "welch";
const ANOVA_METHODS: readonly AnovaMethod[] = ["classic", "welch"];

type GroupsRule = (groups: number[][]) => FormulaValue;

/** (range1, range2, …, [method]): "classic" when left out. */
const byMethod = (rules: Record<AnovaMethod, GroupsRule>): FunctionHandler =>
  overGroupsWithWord(ANOVA_METHODS, "classic", (groups, method) => rules[method](groups));

const welchTest = (groups: number[][]): TestOutcome => {
  const result = welchAnova(groups);
  return isSpreadsheetErrorValue(result) ? result : { statistic: result.f, pvalue: result.p };
};

/** ANOVA.TEST(range1, range2, …, [method], [detail]). */
const anovaTestHandler = withDetailFlag((detail) =>
  byMethod({ classic: (groups) => testAnswer(oneWayAnovaTest(groups), detail), welch: (groups) => testAnswer(welchTest(groups), detail) }),
);

const isNumberCell = (cell: CellValue): boolean => typeof cell === "number";

/** ANOVA2's table: its first error cell, or #VALUE! for a cell that is not a number (a blank too). */
function numberTable(args: string[], context: FunctionContext): Read<number[][]> {
  const grid = cellGridUnlessOversized(args, context, 0);
  if (isSparse(grid)) return storedNumberTableRefusal(grid, isNumberCell);
  const error = grid.flat().find(isSpreadsheetErrorValue);
  if (error) return error;
  const rows = grid.filter(isNumberRow);
  return rows.length === grid.length ? rows : VALUE_ERROR;
}

/** rows_per_sample, truncated; 1 when left out, and below 1 #NUM!. */
function perSampleArg(args: string[], context: FunctionContext): Read<number> {
  const count = optionalNumberArg(args, context, 1, 1);
  if (isSpreadsheetErrorValue(count)) return count;
  return Math.trunc(count) >= 1 ? Math.trunc(count) : NUM_ERROR;
}

/** rows_per_sample, then effect_sizes (FALSE when left out). */
function perSampleAndEffects(args: string[], context: FunctionContext): Read<[number, boolean]> {
  const perSample = perSampleArg(args, context);
  if (isSpreadsheetErrorValue(perSample)) return perSample;
  const effectSizes = booleanArg(args, context, EFFECT_SIZES_AT);
  return isSpreadsheetErrorValue(effectSizes) ? effectSizes : [perSample, effectSizes];
}

// ANOVA2(table, [rows_per_sample], [effect_sizes])
const twoFactorHandler: FunctionHandler = (args, context) => {
  const read = inReadOrder(
    readsTableFirst(requiredArg(context, args, 0)),
    () => numberTable(args, context),
    () => perSampleAndEffects(args, context),
  );
  return isSpreadsheetErrorValue(read) ? read : twoFactorTable(read[0], ...read[1]);
};

const ANOVA_FUNCTIONS = [
  {
    name: "ANOVA.TEST",
    ...DETAIL_SPILLS,
    handler: anovaTestHandler,
    minArgs: 2,
    maxArgs: MAX_GROUPS + 2,
    description:
      'Returns the p-value of a one-way analysis of variance across two or more groups; a last "welch" uses Welch\'s test for unequal variances, as scipy.stats.f_oneway(equal_var=False), and a TRUE after it spills the statistic F and the p-value',
    examples: ["ANOVA.TEST(A2:A20, B2:B20, C2:C20)", 'ANOVA.TEST(A2:A20, B2:B20, C2:C20, "welch")', "ANOVA.TEST(A2:A20, B2:B20, C2:C20, TRUE)"],
  },
  {
    name: "ANOVA.TABLE",
    handler: byMethod({ classic: oneWayTable, welch: welchTable }),
    minArgs: 2,
    maxArgs: MAX_GROUPS + 1,
    spills: true,
    description:
      'One-way analysis of variance table as the Analysis ToolPak\'s "Anova: Single Factor": SS, df, MS, F, P-value, F crit and eta squared for Between Groups, Within Groups and Total; a last "welch" gives Welch\'s F instead; spills (not an Excel function)',
    examples: ["ANOVA.TABLE(A2:A20, B2:B20, C2:C20)", 'ANOVA.TABLE(A2:A20, B2:B20, "welch")'],
  },
  {
    name: "ANOVA2",
    handler: twoFactorHandler,
    minArgs: 1,
    maxArgs: 3,
    spills: true,
    description:
      "Two-factor analysis of variance table as the Analysis ToolPak's two-factor tools: row factor down (rows_per_sample replicates per level, 1 for without replication), column factor across; SS, df, MS, F, P-value and F crit, and with effect_sizes TRUE partial eta squared (each effect's SS over itself and the error's); spills (not an Excel function)",
    examples: ["ANOVA2(B2:D7, 3)", "ANOVA2(B2:D5)", "ANOVA2(B2:D7, 3, TRUE)"],
  },
];

ANOVA_FUNCTIONS.forEach((definition) => functionRegistry.register({ ...definition, category: "Statistical" }));
