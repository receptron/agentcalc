// Whether a cell reference stands as an operand of `&` all by itself. Excel joins a
// blank cell as "" but computes with it as 0, so a blank `A1` in `=A1&"x"` is "",
// while in `=A1*2&"x"` or `="x"&-A1` it is still a number. A comparison binds looser
// than `&`, so in `=A1&A1=""` both blanks are joined as "".

const isSpace = (char: string): boolean => char.trim() === "";

/** What an operand meets on one side: the nearest character that is not a space or a
 *  bracket of `bracket`, and how many such brackets lie between. */
interface Neighbour {
  char: string;
  brackets: number;
}

function neighbour(expr: string, from: number, step: number, bracket: string): Neighbour {
  const position = { at: from, brackets: 0 };
  const skips = (char: string | undefined): boolean => char !== undefined && (isSpace(char) || char === bracket);
  while (skips(expr[position.at])) {
    if (expr[position.at] === bracket) position.brackets += 1;
    position.at += step;
  }
  return { char: expr[position.at] ?? "", brackets: position.brackets };
}

type Binding = "join" | "edge" | "tighter";

const LOOSER_THAN_JOIN = new Set(["", "=", "<", ">"]);

/** How the character an operand meets binds next to `&`: a `&`, something looser that ends the
 *  operand (the expression's edge or a comparison), or something tighter that computes with it. */
const bindingOf = (char: string): Binding => {
  if (char === "&") return "join";
  return LOOSER_THAN_JOIN.has(char) ? "edge" : "tighter";
};

/** The binding on one side. Brackets skipped on this side beyond those closed on the other open
 *  a group that holds more than the operand, so there the operand meets the group's edge. */
const sideBinding = (own: Neighbour, other: Neighbour): Binding => (own.brackets > other.brackets ? "edge" : bindingOf(own.char));

/** Whether `expr.slice(start, end)` is a whole operand of a `&`: a `&` on one side, and on the
 *  other a `&`, a comparison or the edge of the expression, brackets that hold only it aside. */
export function standsAloneInConcat(expr: string, start: number, end: number): boolean {
  const before = neighbour(expr, start - 1, -1, "(");
  const after = neighbour(expr, end, 1, ")");
  const sides = new Set([sideBinding(before, after), sideBinding(after, before)]);
  return sides.has("join") && !sides.has("tighter");
}
