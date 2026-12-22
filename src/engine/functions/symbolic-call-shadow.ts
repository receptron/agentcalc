/**
 * Whether a LAMBDA parameter is spelled like a function called in an expression: the engine binds the name to the
 * parameter there, so a text that calls it cannot be evaluated under those parameters. Names compare case-insensitively.
 * Pure.
 */

import { childrenOf, type Expr } from "./symbolic-expression";

const callNamesOf = (node: Expr): string[] => [...(node.kind === "call" ? [node.name.toUpperCase()] : []), ...childrenOf(node).flatMap(callNamesOf)];

/** Whether one of `parameters` names a function called anywhere in `nodes`. */
export function shadowsCall(parameters: string[], nodes: Expr[]): boolean {
  const called = new Set(nodes.flatMap(callNamesOf));
  return parameters.some((name) => called.has(name.toUpperCase()));
}
