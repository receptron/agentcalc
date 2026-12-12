/**
 * numpy's legacy normal draws, `np.random.RandomState(seed).standard_normal()`: `random_sample` doubles built
 * from two MT19937 words (27 and 26 bits), and the polar method, which keeps the second draw of each pair for
 * the next call (`legacy_gauss`). Pure apart from the stream it advances.
 */

import { mersenneTwister } from "./mt19937";

// random_sample's word shifts, the scale of the high word, and 2^53.
const HIGH_SHIFT = 5;
const LOW_SHIFT = 6;
const HIGH_SCALE = 67108864;
const DOUBLE_SCALE = 9007199254740992;

/** numpy's `random_sample`: a double in [0, 1) from the next two words. */
function uniformDraws(nextWord: () => number): () => number {
  return () => {
    const high = nextWord() >>> HIGH_SHIFT;
    const low = nextWord() >>> LOW_SHIFT;
    return (high * HIGH_SCALE + low) / DOUBLE_SCALE;
  };
}

/** A point in the unit disc (not its centre), drawn as the polar method draws it. */
function discPoint(uniform: () => number): { x1: number; x2: number; r2: number } {
  for (;;) {
    const x1 = 2 * uniform() - 1;
    const x2 = 2 * uniform() - 1;
    const r2 = x1 * x1 + x2 * x2;
    if (r2 < 1 && r2 !== 0) return { x1, x2, r2 };
  }
}

/** `RandomState(seed).standard_normal()`, one draw per call. */
export function legacyNormals(seed: number): () => number {
  const uniform = uniformDraws(mersenneTwister(seed));
  const kept: { value: number | null } = { value: null };
  return () => {
    if (kept.value !== null) {
      const value = kept.value;
      kept.value = null;
      return value;
    }
    const { x1, x2, r2 } = discPoint(uniform);
    const factor = Math.sqrt((-2 * Math.log(r2)) / r2);
    kept.value = factor * x1;
    return factor * x2;
  };
}
