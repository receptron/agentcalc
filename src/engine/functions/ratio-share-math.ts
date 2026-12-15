/** ln x and ln(1 − x) for x = r / (1 + r), from ln r alone, so neither overflows nor rounds to 0. */
export function logsOfRatioShare(logRatio: number): { logX: number; logComplement: number } {
  if (logRatio > 0) {
    const tail = Math.log1p(Math.exp(-logRatio));
    return { logX: -tail, logComplement: -logRatio - tail };
  }
  const tail = Math.log1p(Math.exp(logRatio));
  return { logX: logRatio - tail, logComplement: -tail };
}
