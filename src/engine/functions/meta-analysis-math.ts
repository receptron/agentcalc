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
import { nearestOf, unitsOf, UNIT_EXPONENT } from "./exactRational";
import { cochranQ, dlTau2, exactStudies, iSquared, pmTau2, pooledAt, type ExactStudies, type Pooled } from "./meta-pooling-math";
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
  /** Q as a double, infinite past the largest one. */
  q: number;
  iSquared: number;
  tau2: Read<number>;
}

function heterogeneityOf(studies: ExactStudies, method: MetaMethod): Heterogeneity {
  const exactQ = cochranQ(studies, 0n);
  const tau2 = method === "dl" ? nearestOf(dlTau2(studies, exactQ), UNIT_EXPONENT) : pmTau2(studies);
  return { q: nearestOf(exactQ, UNIT_EXPONENT), iSquared: iSquared(studies, exactQ), tau2 };
}

/** The random-effects pooling with τ² added to every variance; undefined when τ² could not be had. */
function randomPooling(studies: ExactStudies, tau2: Read<number>): Pooled | undefined {
  return isSpreadsheetErrorValue(tau2) || !Number.isFinite(tau2) ? undefined : pooledAt(studies, unitsOf(tau2));
}

function studyRows(studies: readonly Study[], fixed: Pooled, random: Pooled | undefined): CellValue[][] {
  return studies.map((study, index) => [
    study.label,
    ...intervalOf(study.effect, Math.sqrt(study.variance)),
    fixed.shares[index] ?? NUM_ERROR,
    random === undefined ? NUM_ERROR : (random.shares[index] ?? NUM_ERROR),
  ]);
}

function pooledRows(fixed: Pooled, random: Pooled | undefined): CellValue[][] {
  const randomRow = random === undefined ? [NUM_ERROR, NUM_ERROR, NUM_ERROR] : intervalOf(random.mean, random.standardError);
  return [
    ["fixed", ...intervalOf(fixed.mean, fixed.standardError), 1, ""],
    ["random", ...randomRow, "", 1],
  ];
}

/** Q, its degrees of freedom and chi-square p value (0 for a Q past the largest double, as it is), I² in
 *  percent and τ². */
function statisticRows(freedom: number, { q, iSquared, tau2 }: Heterogeneity): CellValue[][] {
  return [
    ["Q", finiteOr(q)],
    ["df", freedom],
    ["pval", Number.isFinite(q) ? chiSquareUpper(q, freedom) : 0],
    ["I2 (%)", iSquared],
    ["tau2", isSpreadsheetErrorValue(tau2) ? tau2 : finiteOr(tau2)],
  ];
}

/** The table, header first. A variance at or below 0 is #NUM!; fewer than two studies #DIV/0!. */
export function metaAnalysis(studies: readonly Study[], method: MetaMethod): CellValue[][] | SpreadsheetError {
  if (studies.some((study) => !(study.variance > 0))) return NUM_ERROR;
  if (studies.length < MIN_STUDIES) return DIV_ZERO_ERROR;
  const exact = exactStudies(
    studies.map((study) => study.effect),
    studies.map((study) => study.variance),
  );
  const fixed = pooledAt(exact, 0n);
  const heterogeneity = heterogeneityOf(exact, method);
  const random = randomPooling(exact, heterogeneity.tau2);
  return [HEADER, ...studyRows(studies, fixed, random), ...pooledRows(fixed, random), ...statisticRows(studies.length - 1, heterogeneity).map(padded)];
}
