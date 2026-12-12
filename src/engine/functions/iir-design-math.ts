/**
 * BUTTER and CHEBY1: scipy.signal.iirfilter's digital design. The analog low-pass prototype's zeros,
 * poles and gain are moved to the band asked for at the prewarped frequencies, then to the z-plane by
 * the bilinear transform, then paired into second-order sections (sos-pairing-math.ts). Pure.
 */

import { NUM_ERROR, type SpreadsheetError } from "../spreadsheet-errors";
import { add, divide, multiply, subtract } from "./complex-math";
import type { Complex } from "./complexNumber";
import { secondOrderSections, type ZerosPolesGain } from "./sos-pairing-math";

export type BandType = "lowpass" | "highpass" | "bandpass" | "bandstop";

/** scipy's band_dict: every spelling iirfilter accepts for each band type. */
export const BAND_SPELLINGS: Readonly<Record<string, BandType>> = {
  lowpass: "lowpass",
  low: "lowpass",
  lp: "lowpass",
  l: "lowpass",
  highpass: "highpass",
  high: "highpass",
  hp: "highpass",
  h: "highpass",
  bandpass: "bandpass",
  band: "bandpass",
  pass: "bandpass",
  bp: "bandpass",
  bandstop: "bandstop",
  stop: "bandstop",
  bands: "bandstop",
  bs: "bandstop",
};

/** The analog prototype: Butterworth, or Chebyshev type I with its passband ripple in dB. */
export type Prototype = { kind: "butter" } | { kind: "cheby1"; ripple: number };

// Past this order the poles crowd so close to one another that rounding decides the design.
export const MAX_FILTER_ORDER = 100;
// iirfilter designs at fs = 2 internally, so its prewarped frequencies are 2·fs·tan(π·Wn/fs) = 4·tan(π·Wn/2).
const DESIGN_FS = 2;

const real = (re: number): Complex => ({ re, im: 0 });
const scaled = (z: Complex, factor: number): Complex => ({ re: z.re * factor, im: z.im * factor });
const product = (values: readonly Complex[]): Complex => values.reduce(multiply, real(1));
const negated = (z: Complex): Complex => ({ re: -z.re, im: -z.im });
const quotient = (a: Complex, b: Complex): Complex => divide(a, b) ?? real(Number.NaN);

/** The principal square root, as numpy's csqrt: no cancellation, and −0 in the imaginary part kept. */
export function principalRoot(z: Complex): Complex {
  const size = Math.hypot(z.re, z.im);
  if (size === 0) return { re: 0, im: z.im };
  const t = Math.sqrt((Math.abs(z.re) + size) / 2);
  if (z.re >= 0) return { re: t, im: z.im / (2 * t) };
  const below = z.im < 0 || Object.is(z.im, -0);
  return { re: Math.abs(z.im) / (2 * t), im: below ? -t : t };
}

/** The poles' angles πm/(2N) for m = −N+1, −N+3, …, N−1, as buttap and cheb1ap step them. */
const poleAngles = (order: number): number[] => Array.from({ length: order }, (_, i) => (Math.PI * (2 * i - order + 1)) / (2 * order));

/** buttap(N) or cheb1ap(N, rp): no zeros, the poles in the left half-plane, the gain. */
function analogPrototype(order: number, prototype: Prototype): ZerosPolesGain {
  if (prototype.kind === "butter") {
    return { zeros: [], poles: poleAngles(order).map((theta) => ({ re: -Math.cos(theta), im: -Math.sin(theta) })), gain: 1 };
  }
  const epsilon = Math.sqrt(10 ** (0.1 * prototype.ripple) - 1);
  if (order === 0) return { zeros: [], poles: [], gain: 10 ** (-prototype.ripple / 20) };
  const mu = Math.asinh(1 / epsilon) / order;
  const poles = poleAngles(order).map((theta) => ({ re: -Math.sinh(mu) * Math.cos(theta), im: -Math.cosh(mu) * Math.sin(theta) }));
  const gain = product(poles.map(negated)).re;
  return { zeros: [], poles, gain: order % 2 === 0 ? gain / Math.sqrt(1 + epsilon * epsilon) : gain };
}

const degreeOf = ({ zeros, poles }: ZerosPolesGain): number => poles.length - zeros.length;
const zerosAt = (count: number, value: Complex): Complex[] => Array.from({ length: count }, () => value);
/** real(Π(−z) / Π(−p)), the gain a transform that inverts the roots multiplies by. */
const inversionGain = ({ zeros, poles }: ZerosPolesGain): number => quotient(product(zeros.map(negated)), product(poles.map(negated))).re;

const toLowpass = (system: ZerosPolesGain, wo: number): ZerosPolesGain => ({
  zeros: system.zeros.map((z) => scaled(z, wo)),
  poles: system.poles.map((p) => scaled(p, wo)),
  gain: system.gain * wo ** degreeOf(system),
});

const toHighpass = (system: ZerosPolesGain, wo: number): ZerosPolesGain => ({
  zeros: [...system.zeros.map((z) => quotient(real(wo), z)), ...zerosAt(degreeOf(system), real(0))],
  poles: system.poles.map((p) => quotient(real(wo), p)),
  gain: system.gain * inversionGain(system),
});

/** Each root r split into r ± √(r² − wo²), every "+" root first, as lp2bp_zpk and lp2bs_zpk concatenate them. */
function splitRoots(roots: readonly Complex[], wo: number): Complex[] {
  const offsets = roots.map((r) => principalRoot(subtract(multiply(r, r), real(wo * wo))));
  return [...roots.map((r, i) => add(r, offsets[i] ?? real(0))), ...roots.map((r, i) => subtract(r, offsets[i] ?? real(0)))];
}

const toBandpass = (system: ZerosPolesGain, wo: number, bw: number): ZerosPolesGain => ({
  zeros: [
    ...splitRoots(
      system.zeros.map((z) => scaled(z, bw / 2)),
      wo,
    ),
    ...zerosAt(degreeOf(system), real(0)),
  ],
  poles: splitRoots(
    system.poles.map((p) => scaled(p, bw / 2)),
    wo,
  ),
  gain: system.gain * bw ** degreeOf(system),
});

function toBandstop(system: ZerosPolesGain, wo: number, bw: number): ZerosPolesGain {
  const degree = degreeOf(system);
  const inverted = (roots: readonly Complex[]): Complex[] =>
    splitRoots(
      roots.map((r) => quotient(real(bw / 2), r)),
      wo,
    );
  return {
    zeros: [...inverted(system.zeros), ...zerosAt(degree, { re: 0, im: wo }), ...zerosAt(degree, { re: 0, im: -wo })],
    poles: inverted(system.poles),
    gain: system.gain * inversionGain(system),
  };
}

/** bilinear_zpk at fs = 2: s ↦ (2fs + s)/(2fs − s), the missing zeros at −1. */
function bilinear(system: ZerosPolesGain): ZerosPolesGain {
  const twice = real(2 * DESIGN_FS);
  const mapped = (s: Complex): Complex => quotient(add(twice, s), subtract(twice, s));
  const gainShare = quotient(product(system.zeros.map((z) => subtract(twice, z))), product(system.poles.map((p) => subtract(twice, p))));
  return {
    zeros: [...system.zeros.map(mapped), ...zerosAt(degreeOf(system), real(-1))],
    poles: system.poles.map(mapped),
    gain: system.gain * gainShare.re,
  };
}

/** The prototype moved to the band at the prewarped critical frequencies (one, or two in order). */
function banded(system: ZerosPolesGain, band: BandType, warped: readonly number[]): ZerosPolesGain {
  const [low = 0, high = 0] = warped;
  if (band === "lowpass") return toLowpass(system, low);
  if (band === "highpass") return toHighpass(system, low);
  const [wo, bw] = [Math.sqrt(low * high), high - low];
  return band === "bandpass" ? toBandpass(system, wo, bw) : toBandstop(system, wo, bw);
}

/** Whether the normalised critical frequencies suit the band: one for low/high-pass, two rising for the
 *  bands, each strictly inside (0, 1). */
const validFrequencies = (band: BandType, wn: readonly number[]): boolean =>
  wn.length === (band === "lowpass" || band === "highpass" ? 1 : 2) && wn.every((w) => w > 0 && w < 1) && (wn.length === 1 || (wn[0] ?? 0) < (wn[1] ?? 0));

/** iirfilter(N, Wn, btype, output="sos"): Wn normalised to the Nyquist frequency; #NUM! for an order
 *  that is not a whole number in 0 … MAX_FILTER_ORDER, frequencies that do not suit the band, or a ripple not above 0. */
export function designIir(order: number, wn: readonly number[], band: BandType, prototype: Prototype): number[][] | SpreadsheetError {
  if (!Number.isInteger(order) || order < 0 || order > MAX_FILTER_ORDER || !validFrequencies(band, wn)) return NUM_ERROR;
  if (prototype.kind === "cheby1" && !(prototype.ripple > 0 && Number.isFinite(prototype.ripple))) return NUM_ERROR;
  const warped = wn.map((w) => 2 * DESIGN_FS * Math.tan((Math.PI * w) / DESIGN_FS));
  const sections = secondOrderSections(bilinear(banded(analogPrototype(order, prototype), band, warped)));
  return sections !== null && sections.every((row) => row.every(Number.isFinite)) ? sections : NUM_ERROR;
}
