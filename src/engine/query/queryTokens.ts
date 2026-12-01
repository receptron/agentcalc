/**
 * The words, numbers, quoted text, backquoted ids and symbols of a QUERY query (Google's
 * Visualization API Query Language). A character the language has no use for fails the query.
 */

/** A query that cannot be read or run; QUERY answers #VALUE! for it. */
export class QueryFailure extends Error {}

export const failQuery = (reason: string): never => {
  throw new QueryFailure(reason);
};

export type QueryToken =
  | { kind: "word"; text: string }
  | { kind: "number"; value: number }
  | { kind: "text"; value: string }
  | { kind: "id"; text: string }
  | { kind: "symbol"; text: string };

const TOKEN =
  /\s*(?:(\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|'([^']*)'|"([^"]*)"|`([^`]*)`|([A-Za-z_][A-Za-z0-9_]*)|(<=|>=|<>|!=|[=<>(),*+\-/]))/g;

function tokenOf(match: RegExpMatchArray): QueryToken {
  const [, number, single, double, backquoted, word, symbol] = match;
  if (number !== undefined) return { kind: "number", value: Number(number) };
  if (single !== undefined || double !== undefined) return { kind: "text", value: single ?? double ?? "" };
  if (backquoted !== undefined) return { kind: "id", text: backquoted };
  if (word !== undefined) return { kind: "word", text: word };
  return { kind: "symbol", text: symbol ?? "" };
}

/** The tokens of `query`, in order; fails where something is not a token. */
export function tokenize(query: string): QueryToken[] {
  const matches = Array.from(query.matchAll(TOKEN));
  const end = matches.reduce((at, match) => (match.index === at ? at + match[0].length : failQuery(`unexpected text at ${at}`)), 0);
  if (query.slice(end).trim() !== "") failQuery(`unexpected text at ${end}`);
  return matches.map(tokenOf);
}
