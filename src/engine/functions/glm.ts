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
import { exactDesignExponentOf, exactResidualSquares, keepsFiniteCells, reportedDeviance } from "./glm-gaussian-exponent-math";
import { type ConstantColumn, constantOnlyCoefficient, failureSide, successCoefficients } from "./glm-complement-math";
import { fitGlm, glmRows, type GlmData, type GlmFit, type GlmModel } from "./glm-math";
import { tableRead } from "./linest";
import { isOversizedTable } from "./linest-math";
import { logitDesign, zSummary } from "./logit-math";
import { inColumnUnits, losslessNearOneExponent, nearOneExponent } from "./pairScale";
import { glmModel } from "./glm-model";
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

/** The successes' coefficients from the failures': a constant-only fit's from its count totals, which round once. */
const mappedBack = (coefficients: readonly number[], constant: ConstantColumn, successes: readonly number[], trials: readonly number[]): number[] =>
  coefficients.length === 1 ? [constantOnlyCoefficient(successes, trials, constant.entry)] : successCoefficients(coefficients, constant);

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

/** The fit and its summary rows, a binomial identity fit near all its trials taken on its failures and its
 *  coefficients mapped back; the rows are the same either way. */
function orientedFit(
  name: FamilyName,
  model: GlmModel,
  glmData: GlmData,
  successes: readonly number[],
  frame: SaturationFrame,
): Read<{ fit: GlmFit; rows: CellValue[][] }> {
  const reflectable = name === "binomial" && model.link === LINKS.identity;
  const reflected = reflectable ? failureSide(successes, glmData.weights, glmData.design) : null;
  const fitted = reflected === null ? glmData : { ...glmData, ys: reflected.failures };
  // failureSide admits only rows whose trials less successes is exact.
  const counts = reflected === null ? successes : successes.map((count, row) => (glmData.weights[row] ?? 1) - count);
  const fit = fitGlm(fitted, reflectable ? saturatedModel(model, counts, glmData.weights, frame) : model);
  if (isSpreadsheetErrorValue(fit)) return fit;
  const rows = glmRows(model, fitted, fit);
  return { fit: reflected === null ? fit : { ...fit, coefficients: mappedBack(fit.coefficients, reflected.constant, successes, glmData.weights) }, rows };
}

interface Observed {
  ys: number[];
  weights: number[];
}

interface FittedTable {
  table: CellValue[][];
  /** The coefficients in the supplied columns' units, the constant's first where there is one. */
  coefficients: number[];
}

/** The summary table of the fit through the design with each column divided by 2^exponentOf(column). */
function fittedTable(
  name: FamilyName,
  model: GlmModel,
  observed: Observed,
  read: OlsData,
  exponentOf: (values: readonly number[]) => number,
): Read<FittedTable> {
  const { data, exponents } = logitDesign(observed.ys, read.data.columns, read.withConstant, exponentOf);
  const glmData = { ...observed, design: data.design };
  const frame = { columns: suppliedColumns(read), exponents, withConstant: read.withConstant };
  const oriented = orientedFit(name, model, glmData, read.data.ys, frame);
  if (isSpreadsheetErrorValue(oriented)) return oriented;
  const table = zSummary({ fit: oriented.fit, exponents, withConstant: read.withConstant, names: read.names }, read.yName, oriented.rows);
  return { table, coefficients: oriented.fit.coefficients.map((coefficient, j) => inColumnUnits(coefficient, exponents, j)) };
}

const suppliedColumns = (read: OlsData): number[][] => [...(read.withConstant ? [read.data.ys.map(() => 1)] : []), ...read.data.columns];

/** Of two least-squares candidates, the one with the smaller residual sum of squares, exactly, provided it answers
 *  every cell `kept` answers as a number and reports no larger a deviance; `kept` on a tie. */
function closerFit(read: OlsData, kept: Read<FittedTable>, candidate: Read<FittedTable>): Read<FittedTable> {
  if (isSpreadsheetErrorValue(candidate)) return kept;
  if (isSpreadsheetErrorValue(kept)) return candidate;
  const squares = (fit: FittedTable): bigint => exactResidualSquares(suppliedColumns(read), read.data.ys, fit.coefficients);
  const keepsStatistics = keepsFiniteCells(kept.table, candidate.table) && !(reportedDeviance(candidate.table) > reportedDeviance(kept.table));
  return keepsStatistics && squares(candidate) < squares(kept) ? candidate : kept;
}

/** The fit's table: a Gaussian identity fit through columns kept exact, where dividing near 1 would round an entry,
 *  answers where its residual sum of squares is the smaller; any other fit is through the near-1 design (count fits'
 *  kept lossless). */
function glmTable(name: FamilyName, model: GlmModel, observed: Observed, read: OlsData): Read<CellValue[][]> {
  const nearOne = fittedTable(name, model, observed, read, model.countRange === true ? losslessNearOneExponent : nearOneExponent);
  const exactOf = name === "gaussian" && model.link === LINKS.identity ? exactDesignExponentOf(read.data.columns) : null;
  const chosen = exactOf === null ? nearOne : closerFit(read, nearOne, fittedTable(name, model, observed, read, exactOf));
  return isSpreadsheetErrorValue(chosen) ? chosen : chosen.table;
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
  const table = glmTable(name, model, observed, read);
  if (isSpreadsheetErrorValue(table)) return table;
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
