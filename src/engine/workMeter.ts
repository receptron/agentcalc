// The work a scan or walk does, told step by step to whoever asks, so a test can bound it by the input's size
// instead of by a clock, which a loaded machine slows. Callers that do not ask pass nothing.

/** Told how many steps (characters read, entries visited) each part of a scan took. */
export type WorkMeter = (steps: number) => void;

export const unmetered: WorkMeter = () => undefined;
