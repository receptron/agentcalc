/** Whether drawn decisions may be held where evaluation now stands: not while a formula naming a sheet the workbook
 *  lacks is evaluated, its parts and LET bindings included, as its failure may come ahead of any draw. */

const vetoes = { open: 0 };

/** `evaluate`'s answer with no decision held in anything it evaluates. */
export function withHoldingVetoed<Answer>(evaluate: () => Answer): Answer {
  vetoes.open += 1;
  try {
    return evaluate();
  } finally {
    vetoes.open -= 1;
  }
}

/** Whether a decision may be held here. */
export const mayHoldDecisions = (): boolean => vetoes.open === 0;
