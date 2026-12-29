/**
 * The range arguments, as written, of the readers being calculated, within which no call is decided ahead
 * (`undecidedArgumentsOf`): one entry per reader open, innermost last. A reader is entered in place and left in a
 * `finally`, as read-ahead scopes are, so a chain of readers across cells costs no more stack.
 */
import { undecidedArgumentsOf } from "./ifDecisionsAhead";
import { logicalLiteralsAsBooleans } from "./logicalLiterals";
import { stripOuterParens } from "./outerParens";
import { percentAsDivision } from "./percentOperator";
import { withoutUnaryPlus } from "./unaryPlus";

const readers: (readonly string[])[] = [];

/** `text` as an argument and a call are compared: written as the evaluator reads a call (outer brackets, unary `+`,
 *  logicals and `%` as it rewrites them), case and spaces aside. */
const comparable = (text: string): string =>
  percentAsDivision(logicalLiteralsAsBooleans(withoutUnaryPlus(stripOuterParens(text.trim()))))
    .replace(/\s+/g, "")
    .toUpperCase();

/** Opens `formula` as a reader when it reads an argument as a range; whether one was opened. */
export function enterUndecidingReader(formula: string): boolean {
  const args = undecidedArgumentsOf(formula);
  if (args.length > 0) readers.push(args.map(comparable));
  return args.length > 0;
}

/** Closes the innermost reader. */
export function leaveUndecidingReader(): void {
  readers.pop();
}

/** Whether `call` is written within a range argument of a reader open, fail closed: any such argument holding its text. */
export const isUndecidedArgument = (call: string): boolean => {
  const written = comparable(call);
  return readers.some((args) => args.some((arg) => arg.includes(written)));
};
