/**
 * OLS's and WLS's cov_type and the argument after it, read into the covariance the summary uses: none
 * (nonrobust), HC0–HC3, cluster with its group column, or HAC with maxlags and use_correction. The rules
 * live in covariance-spec-math.ts and cluster-hac-covariance-math.ts.
 */

import { requiredArg, type FunctionContext } from "../registry";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { scoreCovariance, type ScoreRule } from "./cluster-hac-covariance-math";
import { clusterGroups, covarianceSpec, takesCovarianceArgument, type CovarianceSpec } from "./covariance-spec-math";
import { tableRead } from "./linest";
import { isOversizedTable } from "./linest-math";
import { withoutHeader, type OlsFit } from "./ols-math";
import { asRegressionFailure } from "./regressionFailure";
import { hcCovariance, type CovarianceOf, type RobustCovariance } from "./robust-covariance-math";
import { booleanArg, isLeftOut, type Read } from "./table-args";

/** The covariance a fit's summary uses (none for nonrobust) and how it is tested. */
export interface CovarianceChoice {
  robust: RobustCovariance | null;
  normal?: OlsFit["normal"];
}

/** Where the arguments sit and what the data look like: known_y's grid, has_header and n. */
export interface CovarianceSite {
  at: number;
  yGrid: CellValue[][];
  hasHeader: boolean;
  count: number;
}

const ruleCovariance =
  (rule: ScoreRule): CovarianceOf =>
  (design, residuals, withConstant, source) =>
    scoreCovariance(design, residuals, withConstant, rule, source);

/** cov_type as a word; left out (or empty) it is nonrobust, an error or a non-word #VALUE! as OLS reads
 *  its flags. */
function specArg(args: string[], context: FunctionContext, at: number): Read<CovarianceSpec> {
  if (isLeftOut(args, at)) return { kind: "classic", type: "nonrobust" };
  const value = asRegressionFailure(context.evaluateFormula(requiredArg(context, args, at)));
  if (isSpreadsheetErrorValue(value)) return value;
  return typeof value === "string" ? covarianceSpec(value) : VALUE_ERROR;
}

/** The group labels laid out as known_y, without its header when it has one: #N/A for another shape, as a table too
 *  large to lay out always is. */
function groupLabels(args: string[], context: FunctionContext, site: CovarianceSite): Read<CellValue[]> {
  const grid = tableRead(requiredArg(context, args, site.at + 1), context);
  if (isOversizedTable(grid)) return NA_ERROR;
  const sameShape = grid.length === site.yGrid.length && grid.every((row, index) => row.length === (site.yGrid[index]?.length ?? 0));
  const labels = (site.hasHeader ? withoutHeader(grid, null).yGrid : grid).flat();
  return sameShape && labels.length === site.count ? labels : NA_ERROR;
}

/** Cluster's covariance over the group column: none given is #VALUE!, one group #DIV/0!; the Wald F
 *  is tested with G − 1 degrees of freedom, as statsmodels' df_correction, and is #NUM! when it would
 *  test more than G − 1 coefficients (the covariance's rank is at most G − 1). */
function clusterChoice(args: string[], context: FunctionContext, site: CovarianceSite): Read<CovarianceChoice> {
  if (isLeftOut(args, site.at + 1)) return VALUE_ERROR;
  const labels = groupLabels(args, context, site);
  const read = isSpreadsheetErrorValue(labels) ? labels : clusterGroups(labels);
  if (isSpreadsheetErrorValue(read)) return read;
  if (read.count < 2) return DIV_ZERO_ERROR;
  const robust = { covarianceOf: ruleCovariance({ kind: "cluster", ...read }), waldRank: read.count - 1 };
  return { robust, normal: { fDenominator: read.count - 1 } };
}

/** HAC's covariance with use_correction (FALSE when left out); maxlags at least n is #NUM!. */
function hacChoice(args: string[], context: FunctionContext, site: CovarianceSite, maxLags: number): Read<CovarianceChoice> {
  const corrected = asRegressionFailure(booleanArg(args, context, site.at + 1, false));
  if (isSpreadsheetErrorValue(corrected)) return corrected;
  if (maxLags >= site.count) return NUM_ERROR;
  return { robust: { covarianceOf: ruleCovariance({ kind: "hac", maxLags, corrected }), waldRank: Infinity }, normal: {} };
}

/** The covariance cov_type at `site.at` names; an argument after a type that takes none is #VALUE!. */
export function covarianceChoice(args: string[], context: FunctionContext, site: CovarianceSite): Read<CovarianceChoice> {
  const spec = specArg(args, context, site.at);
  if (isSpreadsheetErrorValue(spec)) return spec;
  if (!takesCovarianceArgument(spec) && !isLeftOut(args, site.at + 1)) return VALUE_ERROR;
  if (spec.kind === "cluster") return clusterChoice(args, context, site);
  if (spec.kind === "hac") return hacChoice(args, context, site, spec.maxLags);
  return { robust: spec.type === "nonrobust" ? null : hcCovariance(spec.type) };
}
