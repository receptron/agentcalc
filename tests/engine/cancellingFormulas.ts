// Generated formulas for the formula-root cancellation snap: a `+`/`-` chain over cells holding a generated
// value list (cancellingLists.ts), written at the root or under a wrapper, with the answer Excel's rule
// gives each: the root's last operation snapped by the independent rule, anything below it plain.

import { generatedValueList, independentlySnappedSum, plainSum } from "./cancellingLists.ts";
import { pick, type Random } from "./seededRandom.ts";

export interface CancellingFormula {
  /** Column A, one value per row. */
  column: number[];
  formula: string;
  /** The answer by Excel's rule; undefined where a partial sum is not finite (the formula is #NUM!). */
  expected: number | boolean | undefined;
  /** Whether the chain's last `+`/`-` is the formula's outermost operator. */
  atRoot: boolean;
}

interface Wrapper {
  write: (chain: string) => string;
  answer: (signed: readonly number[]) => number | boolean;
  atRoot: boolean;
}

const unsigned = (value: number): number => (value === 0 ? 0 : -value);

const SMALLEST_NORMAL = 2 ** -1022;
// Excel's unary minus keeps a value its zero test reads as zero, 0 up to below 2^-1026 (unaryMinus.ts).
const testsAsZero = (value: number): boolean => value >= 0 && value < 2 ** -1026;
const unaryMinus = (value: number): number => (testsAsZero(value) ? value : unsigned(value));
// A product below the smallest normal number is 0 in Excel (subnormalFlush.ts).
const flushed = (value: number): number => (Math.abs(value) < SMALLEST_NORMAL ? 0 : value);

const WRAPPERS: readonly Wrapper[] = [
  { write: (chain) => chain, answer: independentlySnappedSum, atRoot: true },
  { write: (chain) => `0+${chain}`, answer: (signed) => independentlySnappedSum([0, ...signed]), atRoot: true },
  { write: (chain) => `${chain}+0`, answer: (signed) => independentlySnappedSum([...signed, 0]), atRoot: true },
  { write: (chain) => `(${chain})`, answer: plainSum, atRoot: false },
  { write: (chain) => `-(${chain})`, answer: (signed) => unaryMinus(plainSum(signed)), atRoot: false },
  { write: (chain) => `IF(TRUE,${chain})`, answer: plainSum, atRoot: false },
  { write: (chain) => `LET(x,${chain},x)`, answer: plainSum, atRoot: false },
  { write: (chain) => `(${chain})*1`, answer: (signed) => flushed(plainSum(signed)), atRoot: false },
  { write: (chain) => `ABS(${chain})`, answer: (signed) => Math.abs(plainSum(signed)), atRoot: false },
  { write: (chain) => `${chain}=0`, answer: (signed) => plainSum(signed) === 0, atRoot: false },
];

/** `+A2`/`-A2` for each value after the first, its cell holding the value or its negation so the chain adds `signed`.
 *  A first value is not written `-A1` when its cell would hold a value unary minus keeps. */
function writtenChain(signed: readonly number[], random: Random): { column: number[]; chain: string } {
  const negated = signed.map((value, row) => random() < 1 / 2 && !(row === 0 && testsAsZero(unsigned(value))));
  const column = signed.map((value, row) => (negated[row] === true ? unsigned(value) : value));
  const terms = signed.map((_, row) => `${negated[row] === true ? "-" : row === 0 ? "" : "+"}A${row + 1}`);
  return { column, chain: terms.join("") };
}

const partialsFinite = (signed: readonly number[]): boolean => signed.every((_, count) => Number.isFinite(plainSum(signed.slice(0, count + 1))));

/** A chain of two or more generated values, written at the root or under a wrapper. */
export function generatedCancellingFormula(random: Random): CancellingFormula {
  const values = generatedValueList(random);
  const signed = values.length > 1 ? values : [...values, ...values.map(unsigned)];
  const { column, chain } = writtenChain(signed, random);
  const wrapper = pick(random, WRAPPERS);
  const expected = partialsFinite(signed) ? wrapper.answer(signed) : undefined;
  return { column, formula: `=${wrapper.write(chain)}`, expected: expected === 0 ? 0 : expected, atRoot: wrapper.atRoot };
}
