/**
 * The angle of a transform bin scaled by a positive factor, as SPECTROGRAM's "angle" and "phase" take it. Pure.
 */

export interface ComplexBin {
  re: number;
  im: number;
}

const isFiniteBin = (bin: ComplexBin): boolean => Number.isFinite(bin.re) && Number.isFinite(bin.im);

/** The scaled bin's angle, as scipy takes it after scaling, an overflowed part included. A bin that was
 *  `reworked` overflows in scipy's own sums, which answers NaN; where scaling overflows a part of it, this is
 *  the unscaled bin's angle, which a positive factor leaves the same, and NaN where that is not finite either. */
export function scaledBinAngle(bin: ComplexBin, factor: number, reworked: boolean): number {
  const scaled = { re: bin.re * factor, im: bin.im * factor };
  if (!reworked || isFiniteBin(scaled)) return Math.atan2(scaled.im, scaled.re);
  return isFiniteBin(bin) ? Math.atan2(bin.im, bin.re) : Number.NaN;
}
