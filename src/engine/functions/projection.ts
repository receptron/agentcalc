/**
 * Taking a vector's parts along an orthogonal basis out of it, as least squares by Gram–Schmidt does.
 */

export const dot = (left: readonly number[], right: readonly number[]): number => left.reduce((sum, value, index) => sum + value * (right[index] ?? 0), 0);

export interface Projection {
  shares: number[];
  residual: number[];
}

/** One pass: each share taken from what the directions before it left of the vector. Taken from the
 *  vector itself, a share is a difference of terms as large as the vector's mean, and data far from 0
 *  loses digits. */
function projectedOnce(basis: readonly number[][], squaredLengths: readonly number[], vector: readonly number[]): Projection {
  const residual = [...vector];
  const shares = basis.map((direction, index) => {
    const share = dot(direction, residual) / (squaredLengths[index] ?? 1);
    direction.forEach((value, place) => (residual[place] = (residual[place] ?? 0) - share * value));
    return share;
  });
  return { shares, residual };
}

/** Two passes, the second taking out what rounding of the first left along the basis: once the sum of
 *  a column far from 0 passes 2^52, its mean is off by a part of the spread, the first residual is not
 *  orthogonal to the constant, and a slope from it is off in its fifth digit. Twice is enough. */
export function projectedOut(basis: readonly number[][], squaredLengths: readonly number[], vector: readonly number[]): Projection {
  const first = projectedOnce(basis, squaredLengths, vector);
  const second = projectedOnce(basis, squaredLengths, first.residual);
  return { shares: first.shares.map((share, index) => share + (second.shares[index] ?? 0)), residual: second.residual };
}
