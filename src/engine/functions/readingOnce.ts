/**
 * A function context whose readings of a formula are each calculated once, for a call that answers alike: every
 * reading of one argument by the same reader shares one calculation.
 */
import type { FunctionContext } from "../registry";

/** `read`, each text it reads calculated once and kept. */
function keptRead<T>(read: (text: string) => T): (text: string) => T {
  const kept = new Map<string, { value: T }>();
  return (text) => {
    const known = kept.get(text);
    if (known !== undefined) return known.value;
    const value = read(text);
    kept.set(text, { value });
    return value;
  };
}

const keptIfAny = <T>(read: ((text: string) => T) | undefined): ((text: string) => T) | undefined => (read === undefined ? undefined : keptRead(read));

/** `context` with the readers a lookup reads its arrays through each calculating a text once. */
export const readingOnce = (context: FunctionContext): FunctionContext => ({
  ...context,
  evaluateValue: keptIfAny(context.evaluateValue),
  getRangeValues: keptRead(context.getRangeValues),
  getRangeValuesRaw: keptIfAny(context.getRangeValuesRaw),
  getRangeValuesKeepingBlanks: keptIfAny(context.getRangeValuesKeepingBlanks),
  getRangeGrid: keptIfAny(context.getRangeGrid),
  getCalledTableKeepingBlanks: keptIfAny(context.getCalledTableKeepingBlanks),
});
