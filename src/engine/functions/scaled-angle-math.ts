/**
 * The angle of a transform bin scaled by a positive factor, as SPECTROGRAM's "angle" and "phase" take it. Pure.
 */

export interface ComplexBin {
  re: number;
  im: number;
}

const isFiniteBin = (bin: ComplexBin): boolean => Number.isFinite(bin.re) && Number.isFinite(bin.im);

/** The scaled bin's angle, as scipy takes it after scaling. Where scaling overflows a part, the unscaled bin's,
 *  which a positive factor leaves exactly the same; NaN where the unscaled bin is not finite either. */
export function scaledBinAngle(bin: ComplexBin, factor: number): number {
  const scaled = { re: bin.re * factor, im: bin.im * factor };
  if (isFiniteBin(scaled)) return Math.atan2(scaled.im, scaled.re);
  return isFiniteBin(bin) ? Math.atan2(bin.im, bin.re) : Number.NaN;
}
