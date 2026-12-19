/**
 * Whether SHARPE and SORTINO may take their rescue path: SHARPE's carries the mean and spread with their powers of
 * two apart (#327); SORTINO's works the ratio as one exact rational (#333). Pure.
 */

export interface RatioInputs {
  readonly excess: readonly number[];
  readonly level: number;
  readonly periodsPerYear: number;
}

/** True only for finite excess returns, a finite level and finite periods above 0. Every other input takes main's
 *  path with main's checks in main's order, even where the rescue would answer as well: one rule, not a case each. */
export const mayRescue = ({ excess, level, periodsPerYear }: RatioInputs): boolean =>
  Number.isFinite(level) && Number.isFinite(periodsPerYear) && periodsPerYear > 0 && excess.every(Number.isFinite);
