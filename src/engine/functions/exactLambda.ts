/**
 * λ = a − (a + b)·x (= (a + b)·y − b with y = 1 − x), the distance from the mean that the large-shape
 * expansion is written in. Near the mean the product (a + b)·x is almost a, so its rounding error is most
 * of λ: with shapes near 1e12 a rounded product leaves λ only a few digits. The product and the sum a + b
 * are carried as exact pairs of doubles (Dekker's and Knuth's error-free transforms) instead.
 */

// Veltkamp's splitter for doubles: 2^27 + 1.
const SPLITTER = 134217729;
const HALF = 0.5;
const SPLIT_LIMIT = 2 ** 990;
const RESCALE = 2 ** 600;

/** p and q as their sum's double and the rounding error, exactly (Knuth's TwoSum). */
function twoSum(p: number, q: number): [number, number] {
  const sum = p + q;
  const back = sum - p;
  return [sum, p - (sum - back) + (q - back)];
}

/** p into a high and a low half whose products are exact. */
function split(p: number): [number, number] {
  const scaled = SPLITTER * p;
  const high = scaled - (scaled - p);
  return [high, p - high];
}

/** p·q as its double and the rounding error, exactly (Dekker's TwoProduct). */
function twoProduct(p: number, q: number): [number, number] {
  const product = p * q;
  const [ph, pl] = split(p);
  const [qh, ql] = split(q);
  return [product, ph * qh - product + ph * ql + pl * qh + pl * ql];
}

/** (a + b)·t exactly as far as the result needs: the product's double and what is left over. */
function scaledSum(a: number, b: number, t: number): [number, number] {
  const [sum, sumError] = twoSum(a, b);
  const [product, productError] = twoProduct(sum, t);
  return [product, productError + sumError * t];
}

/** λ from whichever of x and y = 1 − x is the smaller, since that one carries its digits. */
export function exactLambda(a: number, b: number, x: number, y: number): number {
  // Splitting overflows past about 2^996, and a + b past the largest number; λ scales with the shapes,
  // so very large shapes are taken down by an exact power of two and the answer taken back up.
  if (Math.max(a, b) > SPLIT_LIMIT && Number.isFinite(a) && Number.isFinite(b)) return RESCALE * exactLambda(a / RESCALE, b / RESCALE, x, y);
  if (x <= HALF) {
    const [product, rest] = scaledSum(a, b, x);
    return a - product - rest;
  }
  const [product, rest] = scaledSum(a, b, y);
  return product - b + rest;
}
