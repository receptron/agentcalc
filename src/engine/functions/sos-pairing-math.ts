/**
 * scipy.signal.zpk2sos with its digital default, pairing="nearest": the poles nearest the unit circle
 * paired with their nearest zeros and placed last, so a cascade's peak gain stays low and the sections
 * come out as scipy's do. Pure.
 */

import type { Complex } from "./complexNumber";

export interface ZerosPolesGain {
  zeros: Complex[];
  poles: Complex[];
  gain: number;
}

// _cplxreal's tolerance: 100 machine epsilons, relative to each root's size.
const PAIR_TOLERANCE = 100 * Number.EPSILON;
const SECTION_WIDTH = 6;

const isReal = (z: Complex): boolean => z.im === 0;
const size = (z: Complex): number => Math.hypot(z.re, z.im);
const distance = (a: Complex, b: Complex): number => Math.hypot(a.re - b.re, a.im - b.im);
const conjugateOf = (z: Complex): Complex => ({ re: z.re, im: -z.im });
const isNearlyReal = (z: Complex): boolean => Math.abs(z.im) <= PAIR_TOLERANCE * size(z);

/** Where each run of roots with (nearly) the same real part starts, as _cplxreal groups them. */
const runStarts = (roots: readonly Complex[]): number[] =>
  roots.flatMap((z, i) => {
    const before = roots[i - 1];
    return before === undefined || z.re - before.re > PAIR_TOLERANCE * size(before) ? [i] : [];
  });

/** Each run of `roots` sorted by the size of its imaginary part. */
function runsByImaginary(roots: readonly Complex[], starts: readonly number[]): Complex[] {
  return starts.flatMap((start, k) => roots.slice(start, starts[k + 1] ?? roots.length).toSorted((a, b) => Math.abs(a.im) - Math.abs(b.im)));
}

/** Each root above the real axis averaged with its conjugate below; null when one is not its conjugate. */
function averagedPairs(above: readonly Complex[], below: readonly Complex[]): Complex[] | null {
  const pairs = above.map((z, i): [Complex, Complex] => [z, below[i] ?? z]);
  if (!pairs.every(([z, partner]) => distance(z, conjugateOf(partner)) <= PAIR_TOLERANCE * size(partner))) return null;
  return pairs.map(([z, partner]) => ({ re: (z.re + partner.re) / 2, im: (z.im - partner.im) / 2 }));
}

/** _cplxreal: the complex roots (one of each conjugate pair, the pair averaged, imaginary part above 0)
 *  then the real ones, both sorted by real part; null when a complex root has no conjugate. */
export function complexThenReal(roots: readonly Complex[]): Complex[] | null {
  const sorted = roots.toSorted((a, b) => a.re - b.re || Math.abs(a.im) - Math.abs(b.im));
  const complex = sorted.filter((z) => !isNearlyReal(z));
  const upper = complex.filter((z) => z.im > 0);
  if (2 * upper.length !== complex.length) return null;
  const starts = runStarts(upper);
  const below = complex.filter((z) => z.im < 0);
  const averaged = averagedPairs(runsByImaginary(upper, starts), runsByImaginary(below, starts));
  return averaged === null ? null : [...averaged, ...sorted.filter(isNearlyReal).map((z) => ({ re: z.re, im: 0 }))];
}

/** The index of the root nearest the unit circle; the first of equals, as numpy's argmin. */
const worstIndex = (roots: readonly Complex[], among: readonly number[]): number =>
  among.reduce((best, i) => (Math.abs(1 - size(roots[i] ?? { re: 0, im: 0 })) < Math.abs(1 - size(roots[best] ?? { re: 0, im: 0 })) ? i : best), among[0] ?? 0);

const indexesOf = (roots: readonly Complex[], keep: (z: Complex) => boolean): number[] => roots.flatMap((z, i) => (keep(z) ? [i] : []));

/** _nearest_real_complex_idx: the index of the zero nearest `to` among the real, the complex or any zeros. */
function nearestIndex(zeros: readonly Complex[], to: Complex, which: "real" | "complex" | "any"): number {
  const order = zeros.map((_, i) => i).toSorted((a, b) => distance(zeros[a] ?? to, to) - distance(zeros[b] ?? to, to));
  if (which === "any") return order[0] ?? 0;
  return order.find((i) => isReal(zeros[i] ?? to) === (which === "real")) ?? 0;
}

/** The monic polynomial with these (up to two) roots, real when they are real or a conjugate pair. */
function monic(roots: readonly Complex[]): number[] {
  const [first, second] = roots;
  if (first === undefined) return [1];
  if (second === undefined) return [1, -first.re];
  return [1, -(first.re + second.re), first.re * second.re - first.im * second.im];
}

/** Coefficients right-aligned in three places. */
const aligned = (coefficients: number[]): number[] => [...Array.from({ length: 3 - coefficients.length }, () => 0), ...coefficients];

/** _single_zpksos: b and a right-aligned in three places each. */
function section(zeros: readonly Complex[], poles: readonly Complex[]): number[] {
  return [...aligned(monic(zeros)), ...aligned(monic(poles))];
}

interface Remaining {
  zeros: Complex[];
  poles: Complex[];
}

const taken = (roots: readonly Complex[], index: number): [Complex, Complex[]] => [roots[index] ?? { re: 0, im: 0 }, roots.filter((_, i) => i !== index)];

/** A zero for `pole` from what remains, or none; the remaining zeros after it. */
function takeZero(zeros: readonly Complex[], pole: Complex, which: "real" | "complex" | "any"): [Complex | undefined, Complex[]] {
  return zeros.length === 0 ? [undefined, [...zeros]] : taken(zeros, nearestIndex(zeros, pole, which));
}

/** The second pole beside a first: its conjugate, or the real pole nearest the unit circle. */
function secondPole(p1: Complex, poles: readonly Complex[]): [Complex, Complex[]] {
  if (!isReal(p1)) return [conjugateOf(p1), [...poles]];
  return taken(poles, worstIndex(poles, indexesOf(poles, isReal)));
}

/** The general case: p1's partner pole, its nearest zero and that zero's conjugate or the next real zero. */
function pairedSection(p1: Complex, rest: Remaining): [number[], Remaining] {
  const [p2, poles] = secondPole(p1, rest.poles);
  const [z1, zeros] = takeZero(rest.zeros, p1, "any");
  if (z1 === undefined) return [section([], [p1, p2]), { zeros, poles }];
  if (!isReal(z1)) return [section([z1, conjugateOf(z1)], [p1, p2]), { zeros, poles }];
  const [z2, left] = takeZero(zeros, p1, "real");
  return [section(z2 === undefined ? [z1] : [z1, z2], [p1, p2]), { zeros: left, poles }];
}

/** One section around the worst remaining pole, scipy's three cases in turn. */
function nextSection(rest: Remaining): [number[], Remaining] {
  const [p1, poles] = taken(
    rest.poles,
    worstIndex(
      rest.poles,
      rest.poles.map((_, i) => i),
    ),
  );
  const realPoles = poles.filter(isReal).length;
  if (isReal(p1) && realPoles === 0) {
    const [z1, zeros] = takeZero(rest.zeros, p1, "real");
    return [section([z1 ?? { re: 0, im: 0 }, { re: 0, im: 0 }], [p1, { re: 0, im: 0 }]), { zeros, poles }];
  }
  if (poles.length + 1 === rest.zeros.length && !isReal(p1) && realPoles === 1 && rest.zeros.filter(isReal).length === 1) {
    const [z1, zeros] = takeZero(rest.zeros, p1, "complex");
    const zero = z1 ?? { re: 0, im: 0 };
    return [section([zero, conjugateOf(zero)], [p1, conjugateOf(p1)]), { zeros, poles }];
  }
  return pairedSection(p1, { zeros: rest.zeros, poles });
}

const padded = (roots: readonly Complex[], length: number): Complex[] => [...roots, ...Array.from({ length: length - roots.length }, () => ({ re: 0, im: 0 }))];

/** zpk2sos(z, p, k) for a digital system: rows of b₀ b₁ b₂ a₀ a₁ a₂, the gain in the first; null when a
 *  complex root has no conjugate. */
export function secondOrderSections(system: ZerosPolesGain): number[][] | null {
  if (system.zeros.length === 0 && system.poles.length === 0) return [[system.gain, 0, 0, 1, 0, 0]];
  const longest = Math.max(system.zeros.length, system.poles.length);
  const even = longest + (longest % 2);
  const zeros = complexThenReal(padded(system.zeros, even));
  const poles = complexThenReal(padded(system.poles, even));
  if (zeros === null || poles === null) return null;
  const count = even / 2;
  const built = Array.from({ length: count }).reduce<{ sections: number[][]; rest: Remaining }>(
    ({ sections, rest }) => {
      const [made, left] = nextSection(rest);
      return { sections: [made, ...sections], rest: left };
    },
    { sections: [], rest: { zeros, poles } },
  );
  return built.sections.map((row, i) => (i === 0 ? row.map((value, j) => (j < SECTION_WIDTH / 2 ? value * system.gain : value)) : row));
}
