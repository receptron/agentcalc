/**
 * The arguments, as written, of the readers being calculated whose argument calls are not decided ahead
 * (`undecidedArgumentsOf`): one entry per reader open, innermost last. A reader is entered in place and left in a
 * `finally`, as read-ahead scopes are, so a chain of readers across cells costs no more stack.
 */
import { undecidedArgumentsOf } from "./ifDecisionsAhead";

const readers: (readonly string[])[] = [];

/** `text` as an argument and a call are compared: case and spaces aside. */
const comparable = (text: string): string => text.replace(/\s+/g, "").toUpperCase();

/** Opens `formula` as a reader when it is one whose arguments are not decided; whether one was opened. */
export function enterUndecidingReader(formula: string): boolean {
  const args = undecidedArgumentsOf(formula);
  if (args.length > 0) readers.push(args.map(comparable));
  return args.length > 0;
}

/** Closes the innermost reader. */
export function leaveUndecidingReader(): void {
  readers.pop();
}

/** Whether `call` is written as an argument of the innermost reader open. */
export const isUndecidedArgument = (call: string): boolean => readers.at(-1)?.includes(comparable(call)) ?? false;
