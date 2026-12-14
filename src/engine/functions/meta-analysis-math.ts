/**
 * META.ANALYSIS's table: each study's effect, 95% interval and share of the fixed and the random weights,
 * the pooled fixed and random effects with their intervals, then Cochran's Q, its degrees of freedom and p
 * value, I² in percent and τ², as statsmodels' combine_effects with use_t=False. A negative τ² (DL) and a
 * negative I² are taken as 0, the usual DerSimonian-Laird convention, where combine_effects keeps them.
 */

import { withoutNegativeZero } from "../negativeZero";
import { isRangeNumber } from "../numericCoercion";
import { DIV_ZERO_ERROR, NUM_ERROR, VALUE_ERROR, isSpreadsheetErrorValue, type SpreadsheetError } from "../spreadsheet-errors";
import type { CellValue } from "../types";
import { chiSquareUpper } from "./distribution-families-math";
import { nearestEndOf } from "./exact-interval-math";
import { nearestOf, ratio, unitsOf, UNIT_EXPONENT, type Rational } from "./exactRational";
import { cochranQ, dlTau2, exactStudies, iSquared, pmTau2, ZERO, type ExactStudies } from "./meta-pooling-math";
import { cellsAt, cellsNear, type PooledCells } from "./pooled-cells-math";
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
const MIN_STUDIES = 2;
// The exact sums multiply one denominator per distinct variance, each up to a few thousand binary digits; past
// this many the products near a JavaScript string's and BigInt's limits (and take minutes), so it is #NUM!.
export const MAX_DISTINCT_VARIANCES = 1 << 13;
// The normal quantile at 0.975 exactly as statsmodels takes it, norm.isf(0.025) at scipy 1.18.1, which is not
// the double normalQuantile gives: an interval end on a halfway point rounds as statsmodels' does.
const CRITICAL = 1.9599639845400545;

const finiteOr = (value: number): CellValue => (Number.isFinite(value) ? value : NUM_ERROR);
const padded = (row: CellValue[]): CellValue[] => [...row, ...Array.from({ length: HEADER.length - row.length }, () => "")];
/** centre and centre ∓ z·√spreadSquared, each rounded once: centre in units of 2^−1074, spreadSquared in 2^−2148. */
const intervalOf = (centre: Rational, spreadSquared: Rational): CellValue[] => [
  finiteOr(nearestOf(centre, UNIT_EXPONENT)),
  finiteOr(nearestEndOf(centre, spreadSquared, CRITICAL, -1)),
  finiteOr(nearestEndOf(centre, spreadSquared, CRITICAL, 1)),
];
const studyIntervalOf = (study: Study): CellValue[] =>
  intervalOf(ratio(unitsOf(study.effect), 1n), ratio(unitsOf(study.variance) << BigInt(UNIT_EXPONENT), 1n));

/** The error the effects and variances tables answer before any later argument is read: #VALUE! for two
 *  shapes, else the first error cell in either; null when they pair. */
export const pairingError = (effects: ReadTable, variances: ReadTable): SpreadsheetError | null =>
  sameShape(effects, variances) ? firstError([...effects.flat(), ...variances.flat()]) : VALUE_ERROR;

/** The studies of an effects and a variances table of one shape, cell by cell, with the labels beside them
 *  (a study's number from 1 when there are none; a blank label stays blank): a row where either is not a
 *  number is left out. A different shape is #VALUE!, an error cell in any table its error. */
export function studiesOf(effects: ReadTable, variances: ReadTable, labels: ReadTable | null): Read<Study[]> {
  const pairing = pairingError(effects, variances);
  if (pairing !== null) return pairing;
  if (labels !== null && !sameShape(effects, labels)) return VALUE_ERROR;
  // A label is text, so only an error value is an error: a label that spells one ("#N/A") is kept.
  const error = (labels?.flat() ?? []).find(isSpreadsheetErrorValue);
  if (error !== undefined) return error;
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
  /** τ² as the random rows pool at it, in units of 2^−1074: DL's exact fraction, PM's the double shown;
   *  undefined when τ² could not be had. */
  pooledTau2: Rational | undefined;
}

function heterogeneityOf(studies: ExactStudies, method: MetaMethod): Heterogeneity {
  const exactQ = cochranQ(studies, ZERO);
  const statistics = { q: nearestOf(exactQ, UNIT_EXPONENT), iSquared: iSquared(studies, exactQ) };
  if (method === "dl") {
    const exactTau2 = dlTau2(studies, exactQ);
    const tau2 = nearestOf(exactTau2, UNIT_EXPONENT);
    return { ...statistics, tau2, pooledTau2: Number.isFinite(tau2) ? exactTau2 : undefined };
  }
  const tau2 = pmTau2(studies);
  return { ...statistics, tau2, pooledTau2: isSpreadsheetErrorValue(tau2) ? undefined : ratio(unitsOf(tau2), 1n) };
}

function studyRows(studies: readonly Study[], fixed: PooledCells, random: PooledCells | undefined): CellValue[][] {
  return studies.map((study, index) => [
    study.label,
    ...studyIntervalOf(study),
    fixed.shares[index] ?? NUM_ERROR,
    random === undefined ? NUM_ERROR : (random.shares[index] ?? NUM_ERROR),
  ]);
}

const pooledInterval = ({ mean, lower, upper }: PooledCells): CellValue[] => [mean, lower, upper].map(finiteOr);

function pooledRows(fixed: PooledCells, random: PooledCells | undefined): CellValue[][] {
  const randomRow = random === undefined ? [NUM_ERROR, NUM_ERROR, NUM_ERROR] : pooledInterval(random);
  return [
    ["fixed", ...pooledInterval(fixed), 1, ""],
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
// A cell is never −0: a sheet's zero is positive (ATAN2(−1, −0) would be −π).
const positiveZero = (cell: CellValue): CellValue => (typeof cell === "number" ? withoutNegativeZero(cell) : cell);

export function metaAnalysis(studies: readonly Study[], method: MetaMethod): CellValue[][] | SpreadsheetError {
  if (studies.some((study) => !(study.variance > 0) || !Number.isFinite(study.variance) || !Number.isFinite(study.effect))) return NUM_ERROR;
  if (studies.length < MIN_STUDIES) return DIV_ZERO_ERROR;
  if (new Set(studies.map((study) => study.variance)).size > MAX_DISTINCT_VARIANCES) return NUM_ERROR;
  const exact = exactStudies(
    studies.map((study) => study.effect),
    studies.map((study) => study.variance),
  );
  const fixed = cellsAt(exact, ZERO, CRITICAL);
  const heterogeneity = heterogeneityOf(exact, method);
  const random = heterogeneity.pooledTau2 === undefined ? undefined : cellsNear(exact, heterogeneity.pooledTau2, CRITICAL);
  const rows = [HEADER, ...studyRows(studies, fixed, random), ...pooledRows(fixed, random), ...statisticRows(studies.length - 1, heterogeneity).map(padded)];
  return rows.map((row) => row.map(positiveZero));
}
