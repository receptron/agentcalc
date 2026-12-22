/**
 * The rules of CONTROL.CHART and CAPABILITY, as R's qcc computes them: Shewhart limits three standard errors
 * from the centre line, the process deviation estimated within subgroups as qcc's defaults (the mean moving range
 * over d2(2), the mean range over d2(n) up to 25, the pooled deviation over c4 above), and qcc's EWMA and tabular
 * CUSUM. d2 and d3 are the mean and standard deviation of the range of n standard normal values, integrated to
 * double precision where qcc tabulates d2 to three decimals.
 */

import { logBeta } from "./special-functions";
import { meanSummedBy } from "./sampleMean";
import { compensatedSum } from "./multivariate-sample-math";
import { scaleExponent } from "./equilibration";
import { timesPowerOfTwo } from "./scaledNumber";

export const CHART_KINDS = ["i-mr", "xbar-r", "xbar-s", "p", "np", "c", "u", "ewma", "cusum"] as const;
export type ChartKind = (typeof CHART_KINDS)[number];

const SIGMAS = 3;
// Sums carry what each addition rounds away, so a mean is not lost to cancellation, and a constant sample is its value.
const sampleMean = meanSummedBy(compensatedSum);
const EWMA_LAMBDA = 0.2;
const CUSUM_SHIFT = 1;
const CUSUM_INTERVAL = 5;
const SMALLEST_RANGE_SIZE = 2;
/** qcc pools the deviation rather than averaging ranges for subgroups larger than this. */
const LARGEST_AVERAGED_RANGE_SIZE = 25;

/** d2 and d3 for subgroups of 2 up to 50, as tests/tools/generate_control_chart_reference.py integrates them. */
const D2: readonly number[] = [
  1.1283791670955128, 1.6925687506432685, 2.0587507460079286, 2.3259289472810387, 2.534412721222942, 2.704356751213809, 2.847200612090555, 2.970026324418474,
  3.077505461670346, 3.1728727038159996, 3.258455279743826, 3.3359803540982544, 3.4067631081999528, 3.4718268898820748, 3.531982786109576, 3.5878839617653826,
  3.6400637579374444, 3.6889630232076493, 3.7349501195966406, 3.7783358298426206, 3.819384643362834, 3.8583234232850065, 3.8953481484513555, 3.9306292195071135,
  3.964315679522624, 3.996538604013156, 4.027413848246532, 4.057044292095186, 4.085521688343021, 4.112928195276388, 4.139337655857814, 4.1648166719402715,
  4.189425511536969, 4.213218879207904, 4.2362465735129815, 4.2585540507464446, 4.280182910470408, 4.301171315457524, 4.321554356350039, 4.341364369506936,
  4.360631215038835, 4.37938252084268, 4.397643897484961, 4.415439127996887, 4.432790336001004, 4.449718135058962, 4.4662417616916, 4.48237919415841,
  4.4981472587797,
];
const D3: readonly number[] = [
  0.852502466427421, 0.8883680040452051, 0.8798082028249816, 0.8640819410995042, 0.8480396861174966, 0.8332053356222918, 0.8198314897919453, 0.8078342745533207,
  0.7970506735194074, 0.7873146205503282, 0.778478341203384, 0.7704162020637553, 0.7630230956247891, 0.7562114297279429, 0.749908089409913, 0.7440517839607241,
  0.7385908533781727, 0.7334814955188649, 0.7286863457073021, 0.7241733407174982, 0.7199148084342114, 0.7158867354918117, 0.712068175147939, 0.7084407658886476,
  0.7049883378034814, 0.7016965888637151, 0.6985528171693537, 0.6955456982561627, 0.6926650988834255, 0.6899019205211759, 0.687247967147921, 0.6846958330532746,
  0.682238807187213, 0.6798707912632175, 0.6775862293482423, 0.6753800470900881, 0.67324759906624, 0.6711846230049076, 0.6691871998451722, 0.66725171877746,
  0.6653748465472329, 0.6635535004215033, 0.6617848243129878, 0.6600661676346654, 0.658395066523683, 0.6567692271266863, 0.6551865106842601, 0.6536449201898281,
  0.6521425884299521,
];

export const LARGEST_RANGE_SIZE = SMALLEST_RANGE_SIZE + D2.length - 1;

/** One point of a chart: its statistic (CUSUM's upper and lower sums), the centre line and the limits. */
export interface ChartPoint {
  statistics: number[];
  center: number;
  lcl: number;
  ucl: number;
  /** Whether it lies outside, when judged before its values were mapped back to their own units. */
  outside?: boolean;
}

type Groups = readonly (readonly number[])[];

/** d2(n) and d3(n), or undefined past the table. */
export function rangeConstants(size: number): { d2: number; d3: number } | undefined {
  const d2 = D2[size - SMALLEST_RANGE_SIZE];
  const d3 = D3[size - SMALLEST_RANGE_SIZE];
  return d2 === undefined || d3 === undefined ? undefined : { d2, d3 };
}

/** c4(n) = √(2/(n − 1))·Γ(n/2)/Γ((n − 1)/2), through B(½, (n − 1)/2) = √π·Γ((n − 1)/2)/Γ(n/2), whose logarithm keeps its
 *  digits for large n where the difference of two log-gammas cancels. */
export const c4 = (size: number): number => Math.sqrt((2 * Math.PI) / (size - 1)) * Math.exp(-logBeta(1 / 2, (size - 1) / 2));

const range = (values: readonly number[]): number => Math.max(...values) - Math.min(...values);

/** √(Σ(x − centre)² / degrees), the deviations scaled by the largest first so their squares cannot overflow or vanish. */
function rootMeanSquare(deviations: readonly number[], degrees: number): number {
  const scale = deviations.reduce((largest, deviation) => Math.max(largest, Math.abs(deviation)), 0);
  if (scale === 0 || !Number.isFinite(scale)) return scale;
  return scale * Math.sqrt(compensatedSum(deviations.map((deviation) => (deviation / scale) ** 2)) / degrees);
}

const deviationsFromMean = (values: readonly number[]): number[] => {
  const centre = sampleMean(values);
  return values.map((value) => value - centre);
};

const standardDeviation = (values: readonly number[]): number => rootMeanSquare(deviationsFromMean(values), values.length - 1);

/** The grand mean as the mean of the subgroup means, so subgroups that are all alike sit on it exactly. */
const grandMean = (groups: Groups): number => sampleMean(groups.map(sampleMean));

export const movingRanges = (values: readonly number[]): number[] => values.slice(1).map((value, at) => Math.abs(value - (values[at] ?? value)));

const d2Of = (size: number): number => rangeConstants(size)?.d2 ?? Number.NaN;

/** σ within subgroups, as qcc's default for X̄: the mean moving range over d2(2) for single values, the mean range
 *  over d2(n) up to 25 ("UWAVE-R"), and above that the pooled deviation over c4 of its degrees plus one ("RMSDF"). */
export function withinSigma(groups: Groups): number {
  const size = groups[0]?.length ?? 0;
  if (size === 1) return sampleMean(movingRanges(groups.flat())) / d2Of(SMALLEST_RANGE_SIZE);
  if (size <= LARGEST_AVERAGED_RANGE_SIZE) return sampleMean(groups.map(range)) / d2Of(size);
  const degrees = groups.length * (size - 1);
  return rootMeanSquare(groups.flatMap(deviationsFromMean), degrees) / c4(degrees + 1);
}

/** σ within subgroups as the mean standard deviation over c4(n) (qcc's "UWAVE-SD"). */
const withinSigmaBySpread = (groups: Groups): number => sampleMean(groups.map(standardDeviation)) / c4(groups[0]?.length ?? 0);

const flatLimits = (statistics: readonly number[], center: number, halfWidth: number, floor: number): ChartPoint[] =>
  statistics.map((statistic) => ({ statistics: [statistic], center, lcl: Math.max(floor, center - halfWidth), ucl: center + halfWidth }));

/** The X̄ (or individuals) chart: each subgroup's mean, the grand mean, σ/√n limits. */
function meansChart(groups: Groups, sigma: number): ChartPoint[] {
  // σ is scaled by 3/√n, not divided by √n first, so a tiny σ keeps a half-width its quotient would round to 0.
  const halfWidth = sigma * (SIGMAS / Math.sqrt(groups[0]?.length ?? 1));
  return flatLimits(groups.map(sampleMean), grandMean(groups), halfWidth, Number.NEGATIVE_INFINITY);
}

/** The R chart of ranges of `size` values (moving ranges are ranges of two), floored at 0. */
function rangeChart(ranges: readonly number[], size: number): ChartPoint[] {
  const center = sampleMean(ranges);
  const constants = rangeConstants(size);
  const halfWidth = constants === undefined ? Number.NaN : SIGMAS * center * (constants.d3 / constants.d2);
  return flatLimits(ranges, center, halfWidth, 0);
}

/** The S chart, floored at 0. */
function spreadChart(groups: Groups): ChartPoint[] {
  const spreads = groups.map(standardDeviation);
  const center = sampleMean(spreads);
  const factor = c4(groups[0]?.length ?? 0);
  return flatLimits(spreads, center, SIGMAS * center * (Math.sqrt(1 - factor * factor) / factor), 0);
}

/** Values as differences from an origin times a power of two: the origin is the first value when every value lies
 *  within a factor of two of it, so each difference is exact (Sterbenz) and sums far from 0 do not drift, else 0;
 *  the power of two brings the largest difference near 1, exactly, so sums of huge or tiny values stay finite. */
export interface Frame {
  offset: number;
  shift: number;
}

const WITHIN_FACTOR = 2;
const SMALLEST_NORMAL = 2 ** -1022;

function exactOrigin(values: readonly number[]): number {
  const first = values[0] ?? 0;
  return values.every((value) => value / first >= 1 / WITHIN_FACTOR && value / first <= WITHIN_FACTOR) ? first : 0;
}

function framed(groups: Groups): Frame & { groups: number[][] } {
  const offset = exactOrigin(groups.flat());
  const shift = -scaleExponent(groups.flat().map((value) => value - offset));
  return { offset, shift, groups: groups.map((row) => row.map((value) => timesPowerOfTwo(value - offset, shift))) };
}

/** A framed location in the values' own units: the origin added before scaling back when the scaled value alone
 *  would pass the largest double or fall below the normal doubles, so it is rounded once. */
export function unframed({ offset, shift }: Frame, value: number): number {
  const spread = timesPowerOfTwo(value, -shift);
  const roundsOnce = Number.isFinite(spread) && (value === 0 || Math.abs(spread) >= SMALLEST_NORMAL);
  return roundsOnce ? offset + spread : timesPowerOfTwo(timesPowerOfTwo(offset, shift) + value, -shift);
}

/** A location in the frame, such as a specification limit. */
export function framedValue({ offset, shift }: Frame, value: number): number {
  const difference = value - offset;
  return Number.isFinite(difference) ? timesPowerOfTwo(difference, shift) : timesPowerOfTwo(value, shift) - timesPowerOfTwo(offset, shift);
}

const mappedPoint = (point: ChartPoint, map: (value: number) => number): ChartPoint => ({
  statistics: point.statistics.map(map),
  center: map(point.center),
  lcl: map(point.lcl),
  ucl: map(point.ucl),
  outside: isOutOfControl(point),
});

export interface MeasurementCharts {
  chart: ChartPoint[];
  dispersion?: ChartPoint[];
  sigma: number;
  hasSpread: boolean;
}

/** The charts in the values' own units, as `framedCharts` answers them over the framed values, each point judged in
 *  the frame, where no translation has rounded a limit onto a value; single values are shown as given. */
export function measurementCharts(groups: Groups, kind: ChartKind): MeasurementCharts {
  const frame = framed(groups);
  const charts = framedCharts(frame.groups, kind);
  const location = (point: ChartPoint, at: number): ChartPoint => {
    const shown = mappedPoint(point, (value) => unframed(frame, value));
    return kind === "i-mr" ? { ...shown, statistics: [...(groups[at] ?? shown.statistics)] } : shown;
  };
  const spread = (point: ChartPoint): ChartPoint => mappedPoint(point, (value) => timesPowerOfTwo(value, -frame.shift));
  const chart = kind === "cusum" ? charts.chart : charts.chart.map(location);
  const [sigma, hasSpread] = [timesPowerOfTwo(charts.sigma, -frame.shift), charts.sigma > 0];
  return charts.dispersion === undefined ? { chart, sigma, hasSpread } : { chart, dispersion: charts.dispersion.map(spread), sigma, hasSpread };
}

/** The measurement charts' location chart, σ, and for i-mr, xbar-r and xbar-s their dispersion chart. */
function framedCharts(groups: Groups, kind: ChartKind): Omit<MeasurementCharts, "hasSpread"> {
  const size = groups[0]?.length ?? 0;
  if (kind === "xbar-s") {
    const sigma = withinSigmaBySpread(groups);
    return { chart: meansChart(groups, sigma), dispersion: spreadChart(groups), sigma };
  }
  const sigma = withinSigma(groups);
  if (kind === "ewma") return { chart: ewmaChart(groups, sigma), sigma };
  if (kind === "cusum") return { chart: cusumChart(groups, sigma), sigma };
  const ranges = size === 1 ? movingRanges(groups.flat()) : groups.map(range);
  return { chart: meansChart(groups, sigma), dispersion: rangeChart(ranges, Math.max(size, SMALLEST_RANGE_SIZE)), sigma };
}

/** qcc's EWMA, z starting at the grand mean and moving λ of the way from the previous z towards each subgroup mean
 *  (unchanged where the two coincide), its limits widening towards their asymptote. */
function ewmaChart(groups: Groups, sigma: number): ChartPoint[] {
  const center = grandMean(groups);
  const standardError = sigma / Math.sqrt(groups[0]?.length ?? 1);
  const smoothed: number[] = [];
  groups.forEach((group, at) => {
    const previous = smoothed[at - 1] ?? center;
    smoothed.push(previous + EWMA_LAMBDA * (sampleMean(group) - previous));
  });
  return smoothed.map((statistic, at) => {
    const spread = Math.sqrt((EWMA_LAMBDA / (2 - EWMA_LAMBDA)) * (1 - (1 - EWMA_LAMBDA) ** (2 * (at + 1))));
    const halfWidth = SIGMAS * standardError * spread;
    return { statistics: [statistic], center, lcl: center - halfWidth, ucl: center + halfWidth };
  });
}

/** qcc's tabular CUSUM of standardized subgroup means: the upper sum less the slack, the lower plus it, against ±h. */
function cusumChart(groups: Groups, sigma: number): ChartPoint[] {
  const center = grandMean(groups);
  const rootSize = Math.sqrt(groups[0]?.length ?? 1);
  const slack = CUSUM_SHIFT / 2;
  const sums: [number, number][] = [];
  groups.forEach((group, at) => {
    // Over σ, then times √n: σ/√n can round to 0 where σ itself does not.
    const z = ((sampleMean(group) - center) / sigma) * rootSize;
    const [upper, lower] = sums[at - 1] ?? [0, 0];
    sums.push([Math.max(0, upper + z - slack), Math.min(0, lower + z + slack)]);
  });
  return sums.map((statistics) => ({ statistics, center: 0, lcl: -CUSUM_INTERVAL, ucl: CUSUM_INTERVAL }));
}

const total = compensatedSum;

/** The p, np, c and u charts over counts and each sample's size, as qcc's limits: the rate is the total count over
 *  the total size, its standard deviation's root taken apart from the size's so a tiny or huge size neither
 *  underflows nor overflows; np and c centre on the mean count. */
export function attributeChart(counts: readonly number[], sizes: readonly number[], kind: ChartKind): ChartPoint[] {
  const sizeTotal = total(sizes);
  const isConstant = [counts, sizes].every((values) => values.every((value) => value === values[0]));
  const rate = isConstant ? (counts[0] ?? 0) / (sizes[0] ?? 1) : total(counts) / sizeTotal;
  const failureRate = isConstant ? 1 - rate : total(sizes.map((size, at) => size - (counts[at] ?? 0))) / sizeTotal;
  const spread = Math.sqrt(kind === "p" || kind === "np" ? rate * failureRate : rate);
  const inCounts = kind === "np" || kind === "c";
  const center = inCounts ? sampleMean(counts) : rate;
  return counts.map((count, at) => {
    const size = sizes[at] ?? 1;
    const halfWidth = SIGMAS * (inCounts ? spread * Math.sqrt(size) : spread / Math.sqrt(size));
    const ceiling = kind === "p" ? 1 : kind === "np" ? size : Number.POSITIVE_INFINITY;
    return { statistics: [inCounts ? count : count / size], center, lcl: Math.max(0, center - halfWidth), ucl: Math.min(ceiling, center + halfWidth) };
  });
}

export const isFinitePoint = (point: ChartPoint): boolean => [...point.statistics, point.center, point.lcl, point.ucl].every(Number.isFinite);

// A statistic within this share of the limits' half-width of a limit lands on it, as MEDIAN.WEIGHTED judges a boundary:
// limits from decimal data are rounded, so a value exactly on a limit in decimals would otherwise fall by rounding.
const LIMIT_TOLERANCE = 1e-10;

/** Whether a point lies strictly outside its limits, as qcc's beyond.limits, beyond the rounding of the limits. */
export function isOutOfControl({ statistics, center, lcl, ucl }: ChartPoint): boolean {
  const margin = LIMIT_TOLERANCE * Math.max(ucl - center, center - lcl);
  return statistics.some((statistic) => statistic < lcl - margin || statistic > ucl + margin);
}

/** The frame of a process and, in it, its mean and the within and overall deviations capability indices are taken from. */
export interface Capability {
  frame: Frame;
  mean: number;
  sigmaWithin: number;
  sigmaOverall: number;
}

export function capabilityBasis(groups: Groups): Capability {
  const { offset, shift, groups: values } = framed(groups);
  return { frame: { offset, shift }, mean: grandMean(values), sigmaWithin: withinSigma(values), sigmaOverall: standardDeviation(values.flat()) };
}

const SIDES = 2;

/** (high − low)/(parts·σ): over σ first so a tiny gap is kept, over parts first where that passes the largest double. */
function gapOver(high: number, low: number, parts: number, sigma: number): number {
  const gap = high - low;
  if (!Number.isFinite(gap)) return (high / parts - low / parts) / sigma;
  const inSigmas = gap / sigma;
  return Number.isFinite(inSigmas) ? inSigmas / parts : gap / parts / sigma;
}

/** C (or P) indices for one σ, mean, σ and limits all in one frame: the two-sided index, each side's, and the smaller
 *  side's of those given (as Minitab takes a one-sided Cpk; qcc answers NA there). */
export function capabilityIndices(mean: number, sigma: number, lsl: number | undefined, usl: number | undefined): (number | undefined)[] {
  const lower = lsl === undefined ? undefined : gapOver(mean, lsl, SIGMAS, sigma);
  const upper = usl === undefined ? undefined : gapOver(usl, mean, SIGMAS, sigma);
  const both = lsl === undefined || usl === undefined ? undefined : gapOver(usl, lsl, SIDES * SIGMAS, sigma);
  const sides = [lower, upper].filter((side): side is number => side !== undefined);
  return [both, lower, upper, Math.min(...sides)];
}
