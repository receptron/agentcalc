/**
 * The Kaplan-Meier estimator, as statsmodels' SurvfuncRight: a subject leaves at its duration, by the
 * event or censored, and one censored at t is still at risk at t. The median is its quantile(0.5): the
 * first event time where survival is strictly below one half, decided exactly.
 */

/** One subject: when it left, and whether by the event (false: censored). */
export interface Subject {
  duration: number;
  event: boolean;
}

/** A subject of one group, numbered from 0. */
export interface GroupedSubject extends Subject {
  group: number;
}

/** One time with an event: each group's subjects at risk just before it and its events at it. */
export interface RiskStep {
  time: number;
  atRisk: number[];
  events: number[];
}

/** The curve at one event time. */
export interface SurvivalStep {
  time: number;
  atRisk: number;
  events: number;
  survival: number;
  /** Greenwood's standard error; null once the curve reaches 0, where statsmodels has NaN. */
  stdErr: number | null;
}

const HALF_TOLERANCE = 1e-9;

export const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

/** The subjects of each group, counted. */
function groupSizes(subjects: readonly GroupedSubject[], groupCount: number): number[] {
  const sizes = Array.from({ length: groupCount }, () => 0);
  subjects.forEach(({ group }) => {
    sizes[group] = (sizes[group] ?? 0) + 1;
  });
  return sizes;
}

/** Each distinct time with an event, in order, with every group's subjects at risk just before it (one
 *  leaving at it included) and events at it. */
export function riskSteps(subjects: readonly GroupedSubject[], groupCount: number): RiskStep[] {
  const remaining = groupSizes(subjects, groupCount);
  const sorted = subjects.toSorted((a, b) => a.duration - b.duration);
  const steps: RiskStep[] = [];
  sorted.forEach((subject, at) => {
    if (sorted[at - 1]?.duration !== subject.duration) steps.push({ time: subject.duration, atRisk: [...remaining], events: remaining.map(() => 0) });
    const step = steps.at(-1);
    if (step && subject.event) step.events[subject.group] = (step.events[subject.group] ?? 0) + 1;
    remaining[subject.group] = (remaining[subject.group] ?? 0) - 1;
  });
  return steps.filter(({ events }) => sum(events) > 0);
}

/** Each time with an event among subjects of one group, in order, with the subjects at risk just before it and the events at it. */
export const singleGroupSteps = (subjects: readonly Subject[]): { time: number; atRisk: number; events: number }[] =>
  riskSteps(
    subjects.map(({ duration, event }) => ({ duration, event, group: 0 })),
    1,
  ).map(({ time, atRisk: [atRisk = 0], events: [events = 0] }) => ({ time, atRisk, events }));

/** The Kaplan-Meier curve: a step per time with an event, survival the product of 1 - d/n, its
 *  standard error Greenwood's S·sqrt(Σ d/(n(n-d))). */
export function kaplanMeier(subjects: readonly Subject[]): SurvivalStep[] {
  const state = { survival: 1, greenwood: 0 };
  return singleGroupSteps(subjects).map(({ time, atRisk, events }) => {
    state.survival *= 1 - events / atRisk;
    state.greenwood += atRisk === events ? Number.POSITIVE_INFINITY : events / (atRisk * (atRisk - events));
    const stdErr = Number.isFinite(state.greenwood) ? state.survival * Math.sqrt(state.greenwood) : null;
    return { time, atRisk, events, survival: state.survival, stdErr };
  });
}

const greatestCommonDivisor = (a: bigint, b: bigint): bigint => (b === 0n ? a : greatestCommonDivisor(b, a % b));

/** A fraction of whole numbers at or above 0 in lowest terms. */
function lowestTerms(numerator: bigint, denominator: bigint): [bigint, bigint] {
  const divisor = greatestCommonDivisor(numerator, denominator);
  return divisor === 0n ? [numerator, denominator] : [numerator / divisor, denominator / divisor];
}

/** Whether the product of (n - d)/n over `steps` is below one half, in exact whole numbers. */
function exactlyBelowHalf(steps: readonly SurvivalStep[]): boolean {
  const [numerator, denominator] = steps.reduce(
    ([top, bottom]: [bigint, bigint], { atRisk, events }) => lowestTerms(top * BigInt(atRisk - events), bottom * BigInt(atRisk)),
    [1n, 1n],
  );
  return 2n * numerator < denominator;
}

/** Whether the curve after `steps[at]` is below one half: by its value, or exactly where it is close to it. */
function belowHalf(steps: readonly SurvivalStep[], at: number): boolean {
  const survival = steps[at]?.survival ?? 1;
  if (Math.abs(survival - 1 / 2) > HALF_TOLERANCE) return survival < 1 / 2;
  return exactlyBelowHalf(steps.slice(0, at + 1));
}

/** The median survival time: the first event time where the curve is strictly below one half, null when never. */
export function medianSurvival(steps: readonly SurvivalStep[]): number | null {
  const at = steps.findIndex((_step, index) => belowHalf(steps, index));
  return at < 0 ? null : (steps[at]?.time ?? null);
}
