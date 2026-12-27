/**
 * GLM: not an Excel or Google Sheets function; statsmodels' `sm.GLM(y, X, family=…).fit()` summary for
 * the Gaussian, binomial, Poisson, Gamma and negative binomial families, laid out as POISSON.REG lays
 * out its own. The arguments are read as POISSON.REG reads them; the last is the binomial's trials
 * (laid out as known_y, or one number for every row) or the negative binomial's alpha. The rules live
 * in glm-math.ts, glm-families.ts and glm-links.ts.
 */

import { functionRegistry, requiredArg, type FunctionContext, type FunctionHandler } from "../registry";
import { isSpreadsheetErrorValue, NUM_ERROR, VALUE_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { DEFAULT_ALPHA, FAMILY_NAMES, familyOf, type Family, type FamilyName } from "./glm-families";
import { LINK_NAMES, LINKS } from "./glm-links";
import {
  complementedSide,
  type ConstantColumn,
  constantOnlyShare,
  failureSide,
  inversionResolved,
  predictorsResolved,
  successCoefficients,
  tailResolved,
} from "./glm-complement-math";
import { nearestOf, type Rational } from "./exactRational";
import { fitGlm, glmRows, type GlmData, type GlmFit, type GlmModel } from "./glm-math";
import { tableRead } from "./linest";
import { isOversizedTable } from "./linest-math";
import { logitDesign, zSummary } from "./logit-math";
import { losslessNearOneExponent, nearOneExponent } from "./pairScale";
import { glmModel } from "./glm-model";
import { failureShares } from "./glm-tail-math";
import { saturatedCandidate } from "./glm-saturation-math";
import { olsData, type OlsData } from "./ols";
import { coefficientCount, shown, summaryArg, weightsArg } from "./poisson-wls";
import { isLeftOut, optionalNumberArg, type Read } from "./table-args";
import { wordArg } from "./wordArg";
import { withTableRead } from "./tableReadServed";

const PARAMETER_AT = 7;

/** The family and link chosen, the link one the family takes (its default when left out), or #VALUE!. */
function modelArg(args: string[], context: FunctionContext, name: FamilyName, alpha: number): GlmModel | SpreadsheetError {
  const family = familyOf(name, alpha);
  const linkName = wordArg(args, context, 3, LINK_NAMES, family.links[0] ?? "identity");
  if (isSpreadsheetErrorValue(linkName)) return linkName;
  return family.links.includes(linkName) ? glmModel(name, linkName, alpha) : VALUE_ERROR;
}

/** The binomial's trials: one per y as weights are read, one number for every y, or 1s when left out. */
function trialsArg(args: string[], context: FunctionContext, read: OlsData): number[] | SpreadsheetError {
  const ones = read.data.ys.map(() => 1);
  if (isLeftOut(args, PARAMETER_AT)) return ones;
  const grid = tableRead(requiredArg(context, args, PARAMETER_AT), context);
  if (isOversizedTable(grid) || grid.length !== 1 || grid[0]?.length !== 1) return weightsArg(args, context, read, PARAMETER_AT, grid);
  const only = grid[0]?.[0];
  if (isSpreadsheetErrorValue(only)) return only;
  const trials = optionalNumberArg(args, withTableRead(context, args[PARAMETER_AT] ?? "", grid), PARAMETER_AT, 1);
  return isSpreadsheetErrorValue(trials) ? trials : ones.map(() => trials);
}

/** The negative binomial's alpha, above 0; any other family takes no parameter. */
function alphaArg(args: string[], context: FunctionContext, name: FamilyName): number | SpreadsheetError {
  if (name !== "negativebinomial") return isLeftOut(args, PARAMETER_AT) || name === "binomial" ? DEFAULT_ALPHA : VALUE_ERROR;
  const alpha = optionalNumberArg(args, context, PARAMETER_AT, DEFAULT_ALPHA);
  return isSpreadsheetErrorValue(alpha) || alpha > 0 ? alpha : NUM_ERROR;
}

/** The outcomes as the family fits them, with their weights: a binomial's successes as shares of its trials. */
function outcomes(family: Family, ys: number[], trials: number[]): { ys: number[]; weights: number[] } | SpreadsheetError {
  const shares = ys.map((y, row) => y / (trials[row] ?? 1));
  return family.validOutcomes(shares, trials) ? { ys: shares, weights: trials } : NUM_ERROR;
}

/** A constant-only fit's coefficient, exact from its count totals; none where the fit has other columns. */
const exactConstant = (coefficients: readonly number[], constant: ConstantColumn, successes: readonly number[], trials: readonly number[]): Rational[] =>
  coefficients.length === 1 ? [constantOnlyShare(successes, trials, constant.entry)] : [];

/** The supplied design, with each column's power of two, that a saturation check reads beside the counts. */
interface SaturationFrame {
  columns: number[][];
  exponents: number[];
  withConstant: boolean;
}

/** A binomial identity model whose saturation check reads these counts (successes, or failures where fitted). */
const saturatedModel = (model: GlmModel, counts: readonly number[], trials: readonly number[], frame: SaturationFrame): GlmModel => ({
  ...model,
  saturatedNear: (beta) => saturatedCandidate({ successes: counts, trials, columns: frame.columns, exponents: frame.exponents }, beta, frame.withConstant),
});

type Reflection = { failures: number[]; constant: ConstantColumn } | null;

interface SideFit {
  fit: GlmFit;
  rows: CellValue[][];
  reflected: Reflection;
}

/** The fit on one side, successes as they are or (reflected) failures, and its summary rows. */
function sideFit(model: GlmModel, glmData: GlmData, successes: readonly number[], frame: SaturationFrame, reflected: Reflection): Read<SideFit> {
  const fitted = reflected === null ? glmData : { ...glmData, ys: reflected.failures };
  // A reflection admits only rows whose trials less successes is exact.
  const counts = reflected === null ? successes : successes.map((count, row) => (glmData.weights[row] ?? 1) - count);
  const fit = fitGlm(fitted, saturatedModel(model, counts, glmData.weights, frame));
  return isSpreadsheetErrorValue(fit) ? fit : { fit, rows: glmRows(model, fitted, fit), reflected };
}

interface OrientedFit {
  fit: GlmFit;
  rows: CellValue[][];
  exactCoefficients: Rational[];
}

/** A retried side's fit resolves its means against both edges and their predictors' rounding, and its covariance
 *  through the inverse. */
const retryResolved = (side: SideFit, glmData: GlmData): boolean =>
  tailResolved(side.fit.means) &&
  predictorsResolved(glmData.design, side.fit.coefficients, side.fit.means) &&
  inversionResolved(glmData.design, glmData.weights, side.fit.means, side.fit);

/** The chosen side's coefficients on the successes, a constant-only fit's exact from the counts wherever either side
 *  reflects through a constant column, so a retry back onto the successes keeps it. */
function successSide(chosen: SideFit, constant: ConstantColumn | null, successes: readonly number[], trials: readonly number[]): OrientedFit {
  const { fit, rows, reflected } = chosen;
  const exact = constant === null ? [] : exactConstant(fit.coefficients, constant, successes, trials);
  const mapped = reflected === null ? fit.coefficients : successCoefficients(fit.coefficients, reflected.constant);
  return { fit: { ...fit, coefficients: exact.length === 1 ? exact.map((value) => nearestOf(value, 0)) : mapped }, rows, exactCoefficients: exact };
}

/** The first side's fit where its upper tail is resolved; else, for a constant-only design, the other side's where
 *  that one is certified, #NUM! otherwise; the first as before where the design has no other side. A retry with
 *  more columns is #NUM!: a slope there is a difference of near-equal means none of the checks certifies. */
function resolvedSide(first: SideFit, model: GlmModel, glmData: GlmData, successes: readonly number[], frame: SaturationFrame): Read<SideFit> {
  if (tailResolved(first.fit.means)) return first;
  const other = first.reflected === null ? complementedSide(successes, glmData.weights, glmData.design) : null;
  if (first.reflected === null && other === null) return first;
  if (glmData.design.length > 1) return NUM_ERROR;
  const second = sideFit(model, glmData, successes, frame, other);
  return !isSpreadsheetErrorValue(second) && retryResolved(second, glmData) ? second : NUM_ERROR;
}

/** The fit and its summary rows, a binomial identity fit near all its trials taken on its failures and its
 *  coefficients mapped back; the rows are the same either way. */
function orientedFit(name: FamilyName, model: GlmModel, glmData: GlmData, successes: readonly number[], frame: SaturationFrame): Read<OrientedFit> {
  if (name !== "binomial" || model.link !== LINKS.identity) {
    const fit = fitGlm(glmData, model);
    return isSpreadsheetErrorValue(fit) ? fit : { fit, rows: glmRows(model, glmData, fit), exactCoefficients: [] };
  }
  const first = sideFit(model, glmData, successes, frame, failureSide(successes, glmData.weights, glmData.design));
  if (isSpreadsheetErrorValue(first)) return first;
  const chosen = resolvedSide(first, model, glmData, successes, frame);
  if (isSpreadsheetErrorValue(chosen)) return chosen;
  return successSide(chosen, chosen.reflected?.constant ?? first.reflected?.constant ?? null, successes, glmData.weights);
}

/** The failure shares from the counts where a share near 1 keeps them only there: the binomial's log and share links;
 *  the successes too under the log link, whose summary reads them. */
function failuresOf(model: GlmModel, successes: number[], trials: readonly number[]): Pick<GlmData, "failures" | "successes"> {
  if (model.fittedFailure !== undefined) return { failures: failureShares(successes, trials), successes };
  return model.shareTerms === undefined ? {} : { failures: failureShares(successes, trials) };
}

// GLM(known_y, [known_x], [family], [link], [const], [has_header], [summary], [trials_or_alpha])
const glmHandler: FunctionHandler = (args, context) => {
  const read = olsData(args, context, 5, 4);
  if (isSpreadsheetErrorValue(read)) return read;
  const name = wordArg(args, context, 2, FAMILY_NAMES, "gaussian");
  if (isSpreadsheetErrorValue(name)) return name;
  const alpha = alphaArg(args, context, name);
  if (isSpreadsheetErrorValue(alpha)) return alpha;
  const model = modelArg(args, context, name, alpha);
  if (isSpreadsheetErrorValue(model)) return model;
  const summary = summaryArg(args, context, 6);
  if (isSpreadsheetErrorValue(summary)) return summary;
  const trials = name === "binomial" ? trialsArg(args, context, read) : read.data.ys.map(() => 1);
  if (isSpreadsheetErrorValue(trials)) return trials;
  const observed = outcomes(model.family, read.data.ys, trials);
  if (isSpreadsheetErrorValue(observed)) return observed;
  const exponentOf = model.countRange === true ? losslessNearOneExponent : nearOneExponent;
  const { data, exponents } = logitDesign(observed.ys, read.data.columns, read.withConstant, exponentOf);
  const failures = failuresOf(model, read.data.ys, trials);
  const glmData = { ...observed, design: data.design, ...failures };
  const frame = { columns: [...(read.withConstant ? [read.data.ys.map(() => 1)] : []), ...read.data.columns], exponents, withConstant: read.withConstant };
  const oriented = orientedFit(name, model, glmData, read.data.ys, frame);
  if (isSpreadsheetErrorValue(oriented)) return oriented;
  const source = { fit: oriented.fit, exponents, withConstant: read.withConstant, names: read.names, exactCoefficients: oriented.exactCoefficients };
  const table = zSummary(source, read.yName, oriented.rows);
  return shown(table, summary, coefficientCount(read));
};

functionRegistry.register({
  name: "GLM",
  handler: glmHandler,
  minArgs: 1,
  maxArgs: 8,
  category: "Statistical",
  spills: true,
  description:
    'The generalized linear model summary statsmodels\' GLM gives: family "gaussian" (the default), "binomial", "poisson", "gamma" or "negativebinomial", link "identity", "log", "inverse", "logit", "probit" or "cloglog" (the family\'s default when left out); each coefficient (the constant first) with its standard error, z, p and 95% interval, then the log-likelihood, deviance, Pearson chi², pseudo r², observations, degrees of freedom and scale; the last argument is the binomial\'s trials or the negative binomial\'s alpha; spills (not an Excel function)',
  examples: [
    'GLM(B2:B100, C2:E100, "gamma", "log")',
    'GLM(B2:B100, C2:C100, "binomial", , , , , D2:D100)',
    'GLM(B2:B100, C2:C100, "negativebinomial", , , , , 0.5)',
  ],
});
