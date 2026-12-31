/**
 * The refusals made for a value's size (layoutRefusal.ts), counted as they are made: the cap's #NUM! cannot be told
 * apart from a #NUM! a calculation answers once it is a value, so a reader that must tell them apart asks whether its
 * read met one.
 */

const made = { count: 0 };

/** Counts one value refused for its size. */
export const noteLayoutRefusal = (): void => {
  made.count += 1;
};

/** What `read` answers, and whether a value was refused for its size while it ran. */
export function readNotingLayoutRefusals<T>(read: () => T): { value: T; refusalMet: boolean } {
  const before = made.count;
  const value = read();
  return { value, refusalMet: made.count > before };
}

/** How many refusals have been made, to restore once a cell's own formula is calculated: a cell is calculated when another
 *  formula first reads it, and its refusals are its own answer, not the reader's. */
export const layoutRefusalsMade = (): number => made.count;

/** Forgets the refusals made since `count`, as `layoutRefusalsMade` read it. */
export const forgetLayoutRefusalsSince = (count: number): void => {
  made.count = count;
};
