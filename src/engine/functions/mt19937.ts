/**
 * numpy's legacy random stream, `np.random.RandomState(seed)`: the MT19937 Mersenne Twister seeded
 * from a 32-bit whole number, and the masked rejection numpy draws a bounded index with. pandas'
 * `sample(random_state=seed)` draws its rows from this stream, so the same seed gives pandas' rows.
 */

const STATE_LENGTH = 624;
const SHIFT_SPAN = 397;
const SEED_MULTIPLIER = 1812433253;
const UPPER_BIT = 0x80000000;
const LOWER_BITS = 0x7fffffff;
const TWIST_MATRIX = 0x9908b0df;
const TEMPER_B = 0x9d2c5680;
const TEMPER_C = 0xefc60000;
const [SEED_SHIFT, TEMPER_U, TEMPER_S, TEMPER_T, TEMPER_L] = [30, 11, 7, 15, 18];
const MASK_SHIFTS = [1, 2, 4, 8, 16];

/** numpy's `mt19937_seed`: the state a 32-bit seed starts from. */
function seededState(seed: number): Uint32Array {
  const state = new Uint32Array(STATE_LENGTH);
  state[0] = seed >>> 0;
  Array.from({ length: STATE_LENGTH - 1 }, (_slot, at) => at + 1).forEach((at) => {
    const previous = state[at - 1] ?? 0;
    state[at] = (Math.imul(SEED_MULTIPLIER, previous ^ (previous >>> SEED_SHIFT)) + at) >>> 0;
  });
  return state;
}

/** One pass of the twist over the whole state, as `mt19937_gen` makes it. */
function twisted(state: Uint32Array): void {
  Array.from({ length: STATE_LENGTH }, (_slot, at) => at).forEach((at) => {
    const word = ((state[at] ?? 0) & UPPER_BIT) | ((state[(at + 1) % STATE_LENGTH] ?? 0) & LOWER_BITS);
    state[at] = ((state[(at + SHIFT_SPAN) % STATE_LENGTH] ?? 0) ^ (word >>> 1) ^ (word & 1 ? TWIST_MATRIX : 0)) >>> 0;
  });
}

/** MT19937's tempering of one state word into an output word. */
function tempered(word: number): number {
  const first = word ^ (word >>> TEMPER_U);
  const second = first ^ ((first << TEMPER_S) & TEMPER_B);
  const third = second ^ ((second << TEMPER_T) & TEMPER_C);
  return (third ^ (third >>> TEMPER_L)) >>> 0;
}

/** The 32-bit words `np.random.RandomState(seed)` draws, one per call. */
export function mersenneTwister(seed: number): () => number {
  const state = seededState(seed);
  const position = { next: STATE_LENGTH };
  return () => {
    if (position.next >= STATE_LENGTH) {
      twisted(state);
      position.next = 0;
    }
    const word = state[position.next] ?? 0;
    position.next += 1;
    return tempered(word);
  };
}

/** The smallest run of low one bits that covers `max`. */
const coveringMask = (max: number): number => MASK_SHIFTS.reduce((mask, shift) => mask | (mask >>> shift), max) >>> 0;

/** numpy's `random_interval` for `max` below 2^32: a whole number from 0 to max, both included, by
 *  masking each word and drawing again past max; 0 without a draw when max is 0. */
export function boundedIndex(nextWord: () => number, max: number): number {
  if (max === 0) return 0;
  const mask = coveringMask(max);
  const draw = (): number => (nextWord() & mask) >>> 0;
  const first = { value: draw() };
  while (first.value > max) first.value = draw();
  return first.value;
}
