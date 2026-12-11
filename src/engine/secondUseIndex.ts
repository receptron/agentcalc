/**
 * An index over a range's cells, built only when the range is asked a second time. Building one costs
 * more than one scan, so a range asked once (`MATCH(A7,A$1:A7,0)` on every row, each row a different
 * range) is scanned, while a range asked again and again (`MATCH(A7,A:A,0)`) is indexed once.
 */

/** The index to give at each ask: `scanning`, which answers "scan every cell", the first time; the one `build` makes after. */
export function builtOnSecondUse<T>(build: () => T, scanning: T): () => T {
  const state: { asked: boolean; built?: T } = { asked: false };
  return () => {
    if (!state.asked) {
      state.asked = true;
      return scanning;
    }
    state.built ??= build();
    return state.built;
  };
}
