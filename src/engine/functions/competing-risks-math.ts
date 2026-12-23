/**
 * Competing risks' risk sets: at each time with an event of any cause, each group's subjects at risk just
 * before it (one censored at it included), its events of the cause studied and its events of any other cause.
 */

import { sum } from "./survival-math";

/** How a subject left: censored, by the cause studied, or by another cause. */
export type Exit = "censored" | "cause" | "competing";

/** One subject of one group, numbered from 0. */
export interface CompetingSubject {
  duration: number;
  exit: Exit;
  group: number;
}

/** One time with an event of any cause, counted per group. */
export interface CompetingStep {
  time: number;
  atRisk: number[];
  cause: number[];
  competing: number[];
}

const zeros = (count: number): number[] => Array.from({ length: count }, () => 0);

/** The subjects of each group, counted. */
function groupSizes(subjects: readonly CompetingSubject[], groupCount: number): number[] {
  const sizes = zeros(groupCount);
  subjects.forEach(({ group }) => {
    sizes[group] = (sizes[group] ?? 0) + 1;
  });
  return sizes;
}

/** Adds one subject's exit to its time's counts. */
function countExit(step: CompetingStep, { exit, group }: CompetingSubject): void {
  if (exit === "censored") return;
  const counts = exit === "cause" ? step.cause : step.competing;
  counts[group] = (counts[group] ?? 0) + 1;
}

/** Each distinct time with an event of any cause, in order. */
export function competingSteps(subjects: readonly CompetingSubject[], groupCount: number): CompetingStep[] {
  const remaining = groupSizes(subjects, groupCount);
  const sorted = subjects.toSorted((a, b) => a.duration - b.duration);
  const steps: CompetingStep[] = [];
  sorted.forEach((subject, at) => {
    if (sorted[at - 1]?.duration !== subject.duration) {
      steps.push({ time: subject.duration, atRisk: [...remaining], cause: zeros(groupCount), competing: zeros(groupCount) });
    }
    const step = steps.at(-1);
    if (step) countExit(step, subject);
    remaining[subject.group] = (remaining[subject.group] ?? 0) - 1;
  });
  return steps.filter(({ cause, competing }) => sum(cause) + sum(competing) > 0);
}
