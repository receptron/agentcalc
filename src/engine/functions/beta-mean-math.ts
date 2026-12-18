// A Beta distribution's mean α/(α + β), taken through the smaller shape's ratio to the larger: α + β can overflow,
// and so can the larger's ratio to the smaller, where the mean is still a representable double.

/** α/(α + β) for positive finite shapes. */
export function betaMeanWithoutOverflow(alpha: number, beta: number): number {
  if (alpha < beta) {
    const ratio = alpha / beta;
    return ratio / (1 + ratio);
  }
  return 1 / (1 + beta / alpha);
}
