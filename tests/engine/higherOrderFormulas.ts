// Generated LAMBDAs, each with the formulas that call it directly and the ones that call it through a
// parameter, a LET name or a LAMBDA a LAMBDA answers: all of one case should answer alike.

import { pick, type Random } from "./seededRandom";

const PARAMETER_NAMES = ["x", "y", "z"] as const;
const ARGUMENTS = ["1", "-2", "3.5", "0", "A1", "B2", "A3", '"t"', "TRUE", "1/0", "A1:A3"] as const;
const MAX_PARAMETERS = 3;
const MAX_DEPTH = 2;
const NAME_LEAF_SHARE = 0.7;
const LEAF_SHARE = 0.3;
// This share of calls is given one argument fewer or more than the LAMBDA has parameters.
const WRONG_COUNT_SHARE = 0.15;

/** One generated LAMBDA, its arguments, and the formulas that call it. */
export interface HigherOrderCase {
  lambda: string;
  argumentTexts: string[];
  /** The LAMBDA called where it is written. */
  direct: string;
  /** The same call made through a parameter, a LET name, a returned LAMBDA or a deferred call. */
  through: string[];
}

/** A small expression over `names`. */
function expression(random: Random, names: readonly string[], depth: number): string {
  const leaf = (): string => (random() < NAME_LEAF_SHARE ? pick(random, names) : pick(random, ["2", "10", "0"]));
  if (depth >= MAX_DEPTH || random() < LEAF_SHARE) return leaf();
  const [left, right] = [expression(random, names, depth + 1), expression(random, names, depth + 1)];
  return pick(random, [
    `${left}+${right}`,
    `${left}*${right}`,
    `${left}-${right}`,
    `${left}/${right}`,
    `${left}&${right}`,
    `MAX(${left},${right})`,
    `IF(${left}>${right},${left},${right})`,
    `SUM(${left})`,
    `ABS(${left})`,
  ]);
}

/** The formulas that call `lambda` with `argumentTexts`, through a parameter in each way. The last hands each
 *  argument through an identity LAMBDA, so the call is made with a LAMBDA among its arguments. */
function throughForms(lambda: string, argumentTexts: readonly string[]): string[] {
  const args = argumentTexts.join(",");
  const wrapped = argumentTexts.map((arg) => `id(${arg})`).join(",");
  return [
    `=LET(g,LAMBDA(h,h(${args})),g(${lambda}))`,
    `=LAMBDA(h,h(${args}))(${lambda})`,
    `=LET(f,${lambda},g,LAMBDA(h,h(${args})),g(f))`,
    `=LET(g,LAMBDA(h,LAMBDA(q,q(${args}))(h)),g(${lambda}))`,
    `=LET(g,LAMBDA(h,LAMBDA(k,k)(h)),g(${lambda})(${args}))`,
    `=LET(ap,LAMBDA(h,id,h(${wrapped})),ap(${lambda},LAMBDA(v,v)))`,
  ];
}

/** One case drawn from `random`. */
export function higherOrderCase(random: Random): HigherOrderCase {
  const count = 1 + Math.floor(random() * MAX_PARAMETERS);
  const names = PARAMETER_NAMES.slice(0, count);
  const lambda = `LAMBDA(${[...names, expression(random, names, 0)].join(",")})`;
  const given = random() < WRONG_COUNT_SHARE ? count + pick(random, [-1, 1]) : count;
  const argumentTexts = Array.from({ length: given }, () => pick(random, ARGUMENTS));
  return { lambda, argumentTexts, direct: `=${lambda}(${argumentTexts.join(",")})`, through: throughForms(lambda, argumentTexts) };
}
