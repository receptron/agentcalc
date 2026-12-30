// Whether a formula text, its literals blanked (`blankedLiterals`), is written only in tokens a value-only scan accounts
// for. Stated as what is permitted, so a fragment the name scan skips (`1B2`, `.B2`, `$B2`, `[B2]`) is turned away.

// Spaces, a blanked string, a number (an exponent too: a settled draw is written so) ending where no name or cell could
// run on, a name, or an operator.
const TOKEN = /\s+|"_*"|\d+(?:\.\d+)?(?:[eE][-+]?\d+)?(?![A-Za-z0-9_.$])|[A-Za-z_][A-Za-z0-9_.]*|[-+*/^&=<>%,();{}]/y;
const NAME_START = /^[A-Za-z_]/;
const LOGICAL_WORD = /^(?:TRUE|FALSE)$/i;
// A name of letters alone, and none R1C1 notation could read as a row or column.
const LOCAL_NAME = /^(?![RC]$|RC$)[A-Za-z_]+$/i;

/** The names a scan permits: the calls `call` permits, and, where `localNames`, the names a LET may bind. */
export interface PermittedNames {
  call: (name: string) => boolean;
  localNames: boolean;
}

/** Whether the name written at `[start, end)` is permitted: not straight after a string (the name scan skips it), and
 *  a call (its bracket straight after it) `names.call` permits, a logical word, or, where `names.localNames`, a name of
 *  letters alone a LET may bind. */
function isPermittedName(scanned: string, start: number, end: number, names: PermittedNames): boolean {
  if (scanned[start - 1] === '"') return false;
  const name = scanned.slice(start, end);
  return scanned[end] === "(" ? names.call(name) : LOGICAL_WORD.test(name) || (names.localNames && LOCAL_NAME.test(name));
}

/** Whether every character of `scanned` falls in a token `TOKEN` reads, each name one `isPermittedName` permits. */
export function writesOnlyPermittedTokens(scanned: string, names: PermittedNames): boolean {
  const scan = new RegExp(TOKEN.source, "y");
  while (scan.lastIndex < scanned.length) {
    const start = scan.lastIndex;
    const token = scan.exec(scanned);
    if (token === null) return false;
    if (NAME_START.test(token[0]) && !isPermittedName(scanned, start, scan.lastIndex, names)) return false;
  }
  return true;
}
