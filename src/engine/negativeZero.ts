/**
 * Excel has no negative zero: its zero test and its number formats read -0 as 0 (formulon's
 * `tests_as_zero` and `double_format`), so `=-A1` with A1 blank is 0. JavaScript's `-0` would reach
 * `Intl.NumberFormat`, which writes it `-0`.
 */

/** `value`, with -0 read as 0. */
export const withoutNegativeZero = (value: number): number => (value === 0 ? 0 : value);
