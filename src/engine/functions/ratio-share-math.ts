import { twoSum } from "./double-double-math";

/** ln x and ln(1 − x) for x = r / (1 + r), from ln r alone, so neither overflows nor rounds to 0. */
export function logsOfRatioShare(logRatio: number): { logX: number; logComplement: number } {
  if (logRatio > 0) {
    const tail = Math.log1p(Math.exp(-logRatio));
    return { logX: -tail, logComplement: -logRatio - tail };
  }
  const tail = Math.log1p(Math.exp(logRatio));
  return { logX: logRatio - tail, logComplement: -tail };
}

/** `logsOfRatioShare`'s logs and what ln(1 − x) left out, `logRatioLow` being what ln r left out: ln(1 − x) = −ln(1 + r)
 *  moves by −1 / (1 + 1/r) of it, and from r > 1 its own sum −ln r − ln(1 + 1/r) rounds too. */
export function logsOfRatioSharePair(logRatio: number, logRatioLow: number): { logX: number; logComplement: number; logComplementLow: number } {
  const share = logsOfRatioShare(logRatio);
  const carried = -logRatioLow / (1 + Math.exp(-logRatio));
  if (!(logRatio > 0)) return { ...share, logComplementLow: carried };
  const [, error] = twoSum(-logRatio, share.logX);
  return { ...share, logComplementLow: error + carried };
}
