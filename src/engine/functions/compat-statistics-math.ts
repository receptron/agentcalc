/**
 * Excel's compatibility statistical functions whose arguments differ from their replacements: a
 * cumulative flag they do not take, or TDIST's tails. Pure: argument texts in, argument texts out.
 */

/** `args` with `flag` written in at `position`, as the replacement function takes it. */
export const withFlag = (args: readonly string[], position: number, flag: "TRUE" | "FALSE"): string[] => [
  ...args.slice(0, position),
  flag,
  ...args.slice(position),
];

const ONE_TAIL = 1;
const TWO_TAILS = 2;

/** The function TDIST's tails choose (1: right tail, 2: both), or null for any other number. */
export function tdistFunctionFor(tails: number): "T.DIST.RT" | "T.DIST.2T" | null {
  const whole = Math.trunc(tails);
  if (whole === ONE_TAIL) return "T.DIST.RT";
  return whole === TWO_TAILS ? "T.DIST.2T" : null;
}
