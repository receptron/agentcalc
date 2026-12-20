import { twoSum } from "./double-double-math";

/** ln x, ln(1 − x) and what ln(1 − x) left out, for x = r / (1 + r), from ln r alone, so neither overflows nor rounds to
 *  0. `logRatioLow` is what ln r left out; ln(1 − x) = −ln(1 + r) moves by −1 / (1 + 1/r) of it. */
export function logsOfRatioShare(logRatio: number, logRatioLow = 0): { logX: number; logComplement: number; logComplementLow: number } {
  const carried = -logRatioLow / (1 + Math.exp(-logRatio));
  if (logRatio > 0) {
    const tail = Math.log1p(Math.exp(-logRatio));
    const [logComplement, error] = twoSum(-logRatio, -tail);
    return { logX: -tail, logComplement, logComplementLow: error + carried };
  }
  const tail = Math.log1p(Math.exp(logRatio));
  return { logX: logRatio - tail, logComplement: -tail, logComplementLow: carried };
}
