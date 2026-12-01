/** An interrupt handler that stops a QuickJS run after `limit` of its interrupt checks. QuickJS checks
 *  at a fixed count of executed instructions, so this bounds work by what ran, not by the clock: a
 *  slow machine takes longer but stops at the same point, and never stops what a fast one finishes. */
export function afterSteps(limit: number): () => boolean {
  const progress = { checks: 0 };
  return () => {
    progress.checks += 1;
    return progress.checks > limit;
  };
}
