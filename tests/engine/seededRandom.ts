// The seeded generator the generated-input tests share, so a failing case can be
// replayed from the seed it prints.

export type Random = () => number;

const UINT32_RANGE = 4294967296;

/** mulberry32. */
export function seededRandom(seed: number): Random {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (state.value + 0x6d2b79f5) >>> 0;
    const mixed = Math.imul(state.value ^ (state.value >>> 15), 1 | state.value);
    const scrambled = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((scrambled ^ (scrambled >>> 14)) >>> 0) / UINT32_RANGE;
  };
}

/** `check` run `trials` times, each told the random source drawn from `seed`. */
export function forTrials(seed: number, trials: number, check: (random: Random) => void): void {
  const random = seededRandom(seed);
  Array.from({ length: trials }).forEach(() => check(random));
}

/** Each check run once per seed from `baseSeed` on, every seed a fresh stream, told the seed and the check's name. */
export function runSeededChecks(baseSeed: number, seeds: number, checks: readonly ((random: Random, where: string) => void)[]): void {
  Array.from({ length: seeds }, (_, offset) => baseSeed + offset).forEach((seed) => {
    const random = seededRandom(seed);
    checks.forEach((check) => check(random, `seed ${seed} ${check.name}`));
  });
}

/** One of `items`, chosen by `random`. */
export const pick = <T>(random: Random, items: readonly T[]): T => {
  const item = items[Math.floor(random() * items.length)];
  if (item === undefined) throw new Error("pick needs at least one item");
  return item;
};

const LCG_MULTIPLIER = 1103515245;
const LCG_INCREMENT = 12345;
const LCG_MODULUS = 2147483648;

const lcgStep = (value: number): number => (value * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;

/** The linear congruential stream the older generated tests draw from, kept so their seeds replay. */
export function lcgRandom(seed: number): Random {
  const state = { value: seed };
  return () => {
    state.value = lcgStep(state.value);
    return state.value / LCG_MODULUS;
  };
}

/** The same stream as whole numbers below each asked limit, a seed of 0 starting from 1. */
export function lcgBelow(seed: number): (limit: number) => number {
  const state = { value: seed || 1 };
  return (limit) => {
    state.value = lcgStep(state.value);
    return state.value % limit;
  };
}

const WORD_MULTIPLIER = 1664525;
const WORD_INCREMENT = 1013904223;

/** The 32-bit linear congruential stream (Numerical Recipes' constants), as numbers in [0, 1). */
export function wordLcgRandom(seed: number): Random {
  const state = { value: seed >>> 0 };
  return () => {
    state.value = (Math.imul(state.value, WORD_MULTIPLIER) + WORD_INCREMENT) >>> 0;
    return state.value / UINT32_RANGE;
  };
}

/** A double of random sign and mantissa, its binary exponent uniform within ±spread. */
export const anyDouble = (random: Random, spread: number): number => (random() < 0.5 ? -1 : 1) * (1 + random()) * 2 ** Math.floor((random() * 2 - 1) * spread);
