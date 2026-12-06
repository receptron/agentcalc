/**
 * An evaluation that may reach itself again before it finishes, as a computed criteria formula does
 * when it calculates the database function that tests it: the inner reach is answered without
 * evaluating again, so the chain ends instead of recursing until the stack runs out.
 */

/** `evaluate` run for `key`, or `whenReentered` when an evaluation for `key` is already under way in
 *  `active`. The key is taken back however `evaluate` ends, a throw included. */
export function unlessReentered<T>(active: Set<string>, key: string, evaluate: () => T, whenReentered: () => T): T {
  if (active.has(key)) return whenReentered();
  active.add(key);
  try {
    return evaluate();
  } finally {
    active.delete(key);
  }
}
