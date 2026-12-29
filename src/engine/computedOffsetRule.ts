/**
 * Which OFFSET calls whose reference a call computes (`OFFSET(IF(TRUE,A3),0,0)`) may be resolved to their reference
 * ahead, beside a choosing call (referenceCalls.ts), judged over the call's tree (computedOffsetTree.ts). Permitted only
 * where resolving one ahead of its turn, or where the formula would never reach it, cannot be seen: it calls nothing
 * but IF, IFS, CHOOSE, SWITCH, INDEX and OFFSET, and AND, OR and NOT where a value is decided, so it draws, reads the
 * clock, charts and calls back nothing; every value it decides by (a condition, an index, a position, a move) is
 * written numbers and logicals, compared at most once, so it reads no cell's value; and what those calls answer is only
 * a cell, a range of two cells or such a call, a bracketed group only as INDEX's area. No name is permitted, so no
 * binding can read a cell as a value. The formula around it is judged the same way (isPermittedContext): one call that
 * reads each argument whole, over cells, ranges, written values and ranges ending in such OFFSETs. Pure.
 */

import { offsetTree, type OffsetNode } from "./computedOffsetTree";

type DecidesAt = (at: number, count: number) => boolean;

// For each call answering a reference, which arguments decide its answer rather than being answered.
const REFERENCE_CALLS: Readonly<Record<string, DecidesAt>> = {
  IF: (at) => at === 0,
  CHOOSE: (at) => at === 0,
  IFS: (at) => at % 2 === 0,
  SWITCH: (at, count) => at === 0 || (at % 2 === 1 && at < count - 1),
  INDEX: (at) => at > 0,
  OFFSET: (at) => at > 0,
};
// Calls answering a value from written values alone.
const VALUE_CALLS: ReadonlySet<string> = new Set(["IF", "IFS", "CHOOSE", "SWITCH", "AND", "OR", "NOT"]);
// The calls a formula holding a resolved OFFSET may be: each reads every argument whole, as a reference or its values.
const CONTEXT_CALLS: ReadonlySet<string> = new Set(["SUM", "ROWS", "COLUMNS", "COUNT", "COUNTA", "COUNTBLANK", "AVERAGE", "MIN", "MAX"]);
const LEADING_EQUALS = /^=/;

/** Whether `node` is written values alone: a number or logical, one comparison of them, or a value call over them. */
function isWrittenValue(node: OffsetNode): boolean {
  if (node.kind === "value") return true;
  if (node.kind === "comparison") return node.sides.every(isWrittenValue);
  return node.kind === "call" && VALUE_CALLS.has(node.name) && node.args.every(isWrittenValue);
}

/** Whether `node` can only answer a reference: a cell, a range, a permitted reference call, or (where `groupAllowed`)
 *  a bracketed group of such. */
function answersReference(node: OffsetNode, groupAllowed = false): boolean {
  if (node.kind === "cell" || node.kind === "range") return true;
  if (node.kind === "group") return groupAllowed && node.members.every((member) => answersReference(member));
  return node.kind === "call" && isPermittedReferenceCall(node.name, node.args);
}

/** Whether `name(args)` answers a reference as permitted: deciding by written values, answering only references. */
function isPermittedReferenceCall(name: string, args: readonly OffsetNode[]): boolean {
  const decides = Object.hasOwn(REFERENCE_CALLS, name) ? REFERENCE_CALLS[name] : undefined;
  if (decides === undefined) return false;
  const isIndexArea = (at: number): boolean => name === "INDEX" && at === 0;
  return args.every((arg, at) => (decides(at, args.length) ? isWrittenValue(arg) : answersReference(arg, isIndexArea(at))));
}

/** Whether the OFFSET call `text` may be resolved ahead, as the header says. */
export function mayResolveComputedOffset(text: string): boolean {
  const tree = offsetTree(text);
  return tree?.kind === "call" && tree.name === "OFFSET" && isPermittedReferenceCall(tree.name, tree.args);
}

/** Whether `node` may end a range beside a resolved OFFSET: a cell, or an OFFSET call permitted as above. */
const isRangeEnd = (node: OffsetNode): boolean =>
  node.kind === "cell" || (node.kind === "call" && node.name === "OFFSET" && isPermittedReferenceCall(node.name, node.args));

/** Whether `node` may stand as an argument of the formula's call: a written value, cell or range, a permitted OFFSET,
 *  or a span between two of those. */
const isContextArgument = (node: OffsetNode): boolean =>
  node.kind === "value" || node.kind === "range" || isRangeEnd(node) || (node.kind === "span" && node.ends.every(isRangeEnd));

/** Whether `formula` (its `=` optional) is one call of CONTEXT_CALLS over arguments isContextArgument permits, read as a
 *  tree of the evaluator's own tokens: so nothing around a permitted OFFSET (a sheet, a space, a catcher, another
 *  reference call, a call reading the formula's own text) is read before or beside its resolution. */
export function isPermittedContext(formula: string): boolean {
  const tree = offsetTree(formula.replace(LEADING_EQUALS, ""));
  return tree?.kind === "call" && CONTEXT_CALLS.has(tree.name) && tree.args.every(isContextArgument);
}
