/**
 * META.ANALYSIS's table: each study's effect, 95% interval and share of the fixed and the random weights,
 * the pooled fixed and random effects with their intervals, then Cochran's Q, its degrees of freedom and p
 * value, I² in percent and τ², as statsmodels' combine_effects with use_t=False. A negative τ² (DL) and a
 * negative I² are taken as 0, the usual DerSimonian-Laird convention, where combine_effects keeps them.
 */

import { isRangeNumber } from "../numericCoercion";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import { normalQuantile } from "./distribution-math";
import { asVariances, cochranQ, dlTau2, pmTau2, pooled, raised, type Pooled } from "./meta-pooling-math";
import { firstError, sameShape, type ReadTable } from "./sheets-statistics-math";
import type { Read } from "./table-args";

export type MetaMethod = "dl" | "pm";
export const META_METHODS: readonly MetaMethod[] = ["dl", "pm"];

export interface Study {
  label: CellValue;
  effect: number;
  variance: number;
}

const HEADER: CellValue[] = ["study", "effect", "lower", "upper", "weight_fixed", "weight_random"];
const ALPHA = 0.05;
const PERCENT = 100;
const MIN_STUDIES = 2;
// The normal quantile at 1 − α/2, as statsmodels' norm.isf(α/2).
const CRITICAL = -normalQuantile(ALPHA / 2);

const finiteOr = (value: number): CellValue => (Number.isFinite(value) ? value : NUM_ERROR);
const padded = (row: CellValue[]): CellValue[] => [...row, ...Array.from({ length: HEADER.length - row.length }, () => "")];
const intervalOf = (centre: number, spread: number): CellValue[] => [
  finiteOr(centre),
  finiteOr(centre - CRITICAL * spread),
  finiteOr(centre + CRITICAL * spread),
];

/** The studies of an effects and a variances table of one shape, cell by cell, with the labels beside them
 *  (a study's number from 1 when there are none): a row where either is not a number is left out. A
 *  different shape is #VALUE!, an error cell in any table its error. */
export function studiesOf(effects: ReadTable, variances: ReadTable, labels: ReadTable | null): Read<Study[]> {
  if (!sameShape(effects, variances) || (labels !== null && !sameShape(effects, labels))) return VALUE_ERROR;
  const error = firstError([...effects.flat(), ...variances.flat(), ...(labels ?? []).flat()]);
  if (error !== null) return error;
  const flatVariances = variances.flat();
  const flatLabels = labels?.flat();
  const kept = effects.flat().flatMap((effect, index) => {
    const variance = flatVariances[index];
    return isRangeNumber(effect) && variance !== undefined && isRangeNumber(variance) ? [{ index, effect: Number(effect), variance: Number(variance) }] : [];
  });
  return kept.map(({ index, effect, variance }, order) => ({ label: flatLabels === undefined ? order + 1 : (flatLabels[index] ?? ""), effect, variance }));
}

interface Heterogeneity {
  q: number;
  tau2: Read<number>;
}

const tau2Of = (effects: number[], variances: number[], q: number, method: MetaMethod): Read<number> =>
  method === "dl" ? dlTau2(variances, q) : pmTau2(effects, variances);

/** The random-effects pooling with τ² added to every variance; undefined when τ² could not be had. */
function randomPooling(effects: number[], variances: number[], { q, tau2 }: Heterogeneity): Pooled | undefined {
  if (!Number.isFinite(q) || isSpreadsheetErrorValue(tau2) || !Number.isFinite(tau2)) return undefined;
  return pooled(effects, raised(variances, tau2));
}

function studyRows(studies: readonly Study[], fixed: Pooled, random: Pooled | undefined): CellValue[][] {
  return studies.map((study, index) => [
    study.label,
    ...intervalOf(study.effect, Math.sqrt(study.variance)),
    fixed.shares[index] ?? NUM_ERROR,
    random === undefined ? NUM_ERROR : finiteOr(random.shares[index] ?? Number.NaN),
  ]);
}

function pooledRows(fixed: Pooled, random: Pooled | undefined): CellValue[][] {
  const randomRow = random === undefined ? [NUM_ERROR, NUM_ERROR, NUM_ERROR] : intervalOf(random.mean, random.standardError);
  return [
    ["fixed", ...intervalOf(fixed.mean, fixed.standardError), 1, ""],
    ["random", ...randomRow, "", 1],
  ];
}

/** Q, its degrees of freedom and chi-square p value, I² = max(0, 1 − df/Q) in percent (0 when Q is 0), τ². */
function statisticRows(freedom: number, { q, tau2 }: Heterogeneity): CellValue[][] {
  const finiteQ = Number.isFinite(q);
  const tau2Cell = isSpreadsheetErrorValue(tau2) ? tau2 : finiteOr(tau2);
  return [
    ["Q", finiteOr(q)],
    ["df", freedom],
    ["pval", finiteQ ? chiSquareUpper(q, freedom) : NUM_ERROR],
    ["I2 (%)", finiteQ ? (q > freedom ? (1 - freedom / q) * PERCENT : 0) : NUM_ERROR],
    ["tau2", finiteQ ? tau2Cell : NUM_ERROR],
  ];
}

/** The table, header first. A variance at or below 0 is #NUM!; fewer than two studies #DIV/0!. */
export function metaAnalysis(studies: readonly Study[], method: MetaMethod): CellValue[][] | SpreadsheetError {
  if (studies.some((study) => !(study.variance > 0))) return NUM_ERROR;
  if (studies.length < MIN_STUDIES) return DIV_ZERO_ERROR;
  const effects = studies.map((study) => study.effect);
  const variances = studies.map((study) => study.variance);
  const fixed = pooled(effects, asVariances(variances));
  const q = cochranQ(effects, asVariances(variances), fixed);
  const heterogeneity: Heterogeneity = { q, tau2: Number.isFinite(q) ? tau2Of(effects, variances, q, method) : NUM_ERROR };
  const random = randomPooling(effects, variances, heterogeneity);
  return [HEADER, ...studyRows(studies, fixed, random), ...pooledRows(fixed, random), ...statisticRows(studies.length - 1, heterogeneity).map(padded)];
}
