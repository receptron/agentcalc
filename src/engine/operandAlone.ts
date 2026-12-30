/** An operand a decision kept for its choice: where it is written in the choice, and its text. */
export interface KeptOperand {
  place: number;
  text: string;
}

// Number literals, arithmetic and comparison operators, brackets and spaces: nothing that draws, reads or names.
const DRAWS_NOTHING = /^[\d.\s+\-*/^<>=()%]*$/;

/** Whether `operand` stands alone in the argument written `arg` at `start` in its choice: PERMITTED only where it is
 *  written at its place inside the argument and everything else there is a number literal, an arithmetic or comparison
 *  operator, a bracket or a space, so nothing beside it draws or reads. */
export function standsAlone(arg: string, start: number, { place, text }: KeptOperand): boolean {
  if (!Number.isInteger(start) || !Number.isInteger(place) || start < 0 || text.length === 0) return false;
  const offset = place - start;
  if (offset < 0 || offset + text.length > arg.length || !arg.startsWith(text, offset)) return false;
  return DRAWS_NOTHING.test(arg.slice(0, offset) + arg.slice(offset + text.length));
}

/** Whether the decider written `decider` at `start` in its choice is decided by one kept operand standing alone in it,
 *  the only kept operand inside it. */
export function isDecidedByKept(decider: string, start: number, kept: readonly KeptOperand[]): boolean {
  const inside = kept.filter(({ place, text }) => place >= start && place + text.length <= start + decider.length);
  const [only] = inside;
  return inside.length === 1 && only !== undefined && standsAlone(decider, start, only);
}
