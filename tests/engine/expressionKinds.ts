// The compound shapes the expression generators share: operators, grouping, `--`, negation, a value
// function, IF and IFERROR, each built from `inner` expressions.

import { pick, type Random } from "./seededRandom.ts";

/** Makers of compound expressions around `inner`, each to be picked at random. */
export const valueCompounds = (random: Random, inner: () => string, operators: string[], calls: string[]): (() => string)[] => [
  () => `${inner()}${pick(random, operators)}${inner()}`,
  () => `(${inner()}${pick(random, operators)}${inner()})`,
  () => `--(${inner()})`,
  () => `-${inner()}`,
  () => `${pick(random, calls)}(${inner()})`,
  () => `IF(${inner()},${inner()},${inner()})`,
  () => `IFERROR(${inner()},0)`,
];
