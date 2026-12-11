/**
 * The power divergence statistics of scipy.stats.power_divergence, which chi2_contingency's lambda_
 * chooses: Cressie and Read's family 2/(λ(λ+1)) Σ O((O/E)^λ − 1), with its limits at λ = 0 (the
 * G-test, 2 Σ O ln(O/E)) and λ = −1 (2 Σ E ln(E/O)) written out as scipy writes them.
 */

export const LAMBDA_WORDS = ["pearson", "log-likelihood", "freeman-tukey", "mod-log-likelihood", "neyman", "cressie-read"] as const;
export type LambdaWord = (typeof LAMBDA_WORDS)[number];

const CRESSIE_READ = 2 / 3;
const LAMBDAS: Record<LambdaWord, number> = {
  pearson: 1,
  "log-likelihood": 0,
  "freeman-tukey": -0.5,
  "mod-log-likelihood": -1,
  neyman: -2,
  "cressie-read": CRESSIE_READ,
};

/** One cell's term of the statistic, from its observed and expected counts. */
export type DivergenceTerm = (observed: number, expected: number) => number;

/** x·ln(y), 0 where x is 0 whatever y is (scipy's xlogy). */
const xLogY = (x: number, y: number): number => (x === 0 ? 0 : x * Math.log(y));

/** The term scipy sums for the word's λ. */
export function divergenceTerm(word: LambdaWord): DivergenceTerm {
  const lambda = LAMBDAS[word];
  if (lambda === 1) return (observed, expected) => (observed - expected) ** 2 / expected;
  if (lambda === 0) return (observed, expected) => 2 * xLogY(observed, observed / expected);
  if (lambda === -1) return (observed, expected) => 2 * xLogY(expected, expected / observed);
  return (observed, expected) => (observed * ((observed / expected) ** lambda - 1)) / (0.5 * lambda * (lambda + 1));
}
