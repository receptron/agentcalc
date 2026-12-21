/**
 * LAPACK's lanv2: the Schur factorization of a real 2×2 block [a b; c d] = [cs −sn; sn cs]·[aa bb; cc dd]·[cs sn; −sn cs]
 * in standard form, either upper triangular (cc = 0, a real pair) or with aa = dd and bb·cc < 0 (a complex pair
 * aa ± √(−bb·cc)·i). MSCHUR's QR iteration settles each 2×2 block through it, as gees does. Pure.
 */

export interface StandardBlock {
  a: number;
  b: number;
  c: number;
  d: number;
  cs: number;
  sn: number;
}

const HALF = 0.5;
// lanv2's MULTPL: a discriminant below this many ε is treated as a complex or equal pair.
const DISCRIMINANT_MULTIPLE = 4;
// lanv2's safmn2 and its reciprocal: the base to the power int(log_base(safmin/ε)/2).
const SAFE_SMALL = 2 ** -485;
const SAFE_LARGE = 1 / SAFE_SMALL;
// lanv2 rescales σ and a − d at most this many times.
const MAX_RESCALES = 20;

/** Fortran's SIGN(1, x) as the LAPACK scipy links evaluates it: −0 counts as positive. */
const signOf = (x: number): number => (x < 0 ? -1 : 1);
const withSign = (size: number, of: number): number => signOf(of) * Math.abs(size);

/** The real pair: the rotation that zeroes c, with z = p + sign(p)·√(p² + bc). */
function realPair(block: StandardBlock, p: number, bcMax: number, bcMis: number, scale: number, z: number): StandardBlock {
  const shifted = p + withSign(Math.sqrt(scale) * Math.sqrt(z), p);
  const tau = Math.hypot(block.c, shifted);
  return { a: block.d + shifted, b: block.b - block.c, c: 0, d: block.d - (bcMax / shifted) * bcMis, cs: shifted / tau, sn: block.c / tau };
}

/** σ = b + c and a − d brought into range by powers of safmn2, as lanv2's loop does. */
function rescaled(sigma: number, temp: number): { sigma: number; temp: number } {
  let [s, t] = [sigma, temp];
  for (let count = 1; count <= MAX_RESCALES + 1; count += 1) {
    const scale = Math.max(Math.abs(t), Math.abs(s));
    if (scale >= SAFE_LARGE) [s, t] = [s * SAFE_SMALL, t * SAFE_SMALL];
    else if (scale <= SAFE_SMALL) [s, t] = [s * SAFE_LARGE, t * SAFE_LARGE];
    else break;
    if (count > MAX_RESCALES) break;
  }
  return { sigma: s, temp: t };
}

/** The rotation making the diagonal equal: [aa bb; cc dd] = Rᵀ·[a b; c d]·R. */
function equalDiagonal({ a, b, c, d }: StandardBlock): StandardBlock {
  const { sigma, temp } = rescaled(b + c, a - d);
  const p = HALF * temp;
  const tau = Math.hypot(sigma, temp);
  const cs = Math.sqrt(HALF * (1 + Math.abs(sigma) / tau));
  const sn = -(p / (tau * cs)) * signOf(sigma);
  const [aa, bb, cc, dd] = [a * cs + b * sn, -a * sn + b * cs, c * cs + d * sn, -c * sn + d * cs];
  const [newA, newD] = [aa * cs + cc * sn, -bb * sn + dd * cs];
  const mean = HALF * (newA + newD);
  return { a: mean, b: bb * cs + dd * sn, c: -(aa * sn) + cc * cs, d: mean, cs, sn };
}

/** With equal diagonals: b and c of one sign make a real pair, split by one more rotation; c alone is swapped up. */
function finishEqual(block: StandardBlock): StandardBlock {
  const { a: mean, b, c, cs, sn } = block;
  if (c === 0) return block;
  if (b === 0) return { ...block, b: -c, c: 0, cs: -sn, sn: cs };
  if (signOf(b) !== signOf(c)) return block;
  const [sab, sac] = [Math.sqrt(Math.abs(b)), Math.sqrt(Math.abs(c))];
  const p = withSign(sab * sac, c);
  const tau = 1 / Math.sqrt(Math.abs(b + c));
  const [cs1, sn1] = [sab * tau, sac * tau];
  return { a: mean + p, b: b - c, c: 0, d: mean - p, cs: cs * cs1 - sn * sn1, sn: cs * sn1 + sn * cs1 };
}

/** The general block, neither b nor c zero and not already standard. */
function generalBlock(block: StandardBlock): StandardBlock {
  const p = HALF * (block.a - block.d);
  const bcMax = Math.max(Math.abs(block.b), Math.abs(block.c));
  const bcMis = Math.min(Math.abs(block.b), Math.abs(block.c)) * signOf(block.b) * signOf(block.c);
  const scale = Math.max(Math.abs(p), bcMax);
  const z = (p / scale) * p + (bcMax / scale) * bcMis;
  if (z >= DISCRIMINANT_MULTIPLE * Number.EPSILON) return realPair(block, p, bcMax, bcMis, scale, z);
  return finishEqual(equalDiagonal(block));
}

/** lanv2 on [a b; c d]. */
export function standardBlock(a: number, b: number, c: number, d: number): StandardBlock {
  const block = { a, b, c, d, cs: 1, sn: 0 };
  if (c === 0) return block;
  if (b === 0) return { a: d, b: -c, c: 0, d: a, cs: 0, sn: 1 };
  if (a - d === 0 && signOf(b) !== signOf(c)) return block;
  return generalBlock(block);
}
