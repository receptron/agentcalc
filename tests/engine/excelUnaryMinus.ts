// From formulon subnormal_flush_ops: =-EXP(-720)*2^600 is positive, =-(2^-1022*(1+2^-4)-2^-1022)*2^600 negative.
export const ZERO_TEST_BELOW = 2 ** -1026;

export const testsAsZero = (value: number): boolean => value >= 0 && value < ZERO_TEST_BELOW;

export const excelUnaryMinus = (value: number): number => (testsAsZero(value) ? value : -value);
