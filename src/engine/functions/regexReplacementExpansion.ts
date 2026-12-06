/**
 * A parsed REGEXREPLACE replacement written out for one match. `\u` / `\l` change the next character
 * written, wherever it comes from; text written under `\U` / `\L` is gathered and changed as one run when
 * the run ends, so a sigma in it sees what follows it.
 */

import type { ReplacementToken } from "./regexReplacement";
import { lowerCharacter, lowerText, upperCharacter, upperText } from "./regexReplacementCase";

type CaseMode = "none" | "upper" | "lower";

interface Writer {
  written: string[];
  run: string[];
  runMode: CaseMode;
  nextMode: CaseMode;
}

/** The match a replacement reads: the whole text and RegExp's match of it. */
export interface MatchInText {
  subject: string;
  match: RegExpExecArray;
}

function endRun(writer: Writer): void {
  if (writer.runMode !== "none") {
    const run = writer.run.splice(0).join("");
    writer.written.push(writer.runMode === "upper" ? upperText(run) : lowerText(run));
  }
}

function write(writer: Writer, text: string): void {
  const [first = ""] = text;
  const rest = writer.nextMode !== "none" && first ? text.slice(first.length) : text;
  if (rest !== text) {
    endRun(writer);
    writer.written.push(writer.nextMode === "upper" ? upperCharacter(first) : lowerCharacter(first));
    writer.nextMode = "none";
  }
  (writer.runMode === "none" ? writer.written : writer.run).push(rest);
}

function startRun(writer: Writer, mode: CaseMode): void {
  endRun(writer);
  writer.runMode = mode;
}

/** The text a token writes, null when it names a group the pattern does not have. */
function tokenText(token: ReplacementToken, { subject, match }: MatchInText): string | null {
  if (token.kind === "literal") return token.text;
  if (token.kind === "group") return token.number < match.length ? (match[token.number] ?? "") : null;
  if (token.kind === "named") return match.groups && token.name in match.groups ? (match.groups[token.name] ?? "") : null;
  if (token.kind === "before") return subject.slice(0, match.index);
  if (token.kind === "after") return subject.slice(match.index + match[0].length);
  return token.kind === "subject" ? subject : null;
}

/** Applies a case token to the writer; false when the token is not one. */
function appliedCase(writer: Writer, token: ReplacementToken): boolean {
  if (token.kind === "upperNext" || token.kind === "lowerNext") writer.nextMode = token.kind === "upperNext" ? "upper" : "lower";
  else if (token.kind === "upperRun" || token.kind === "lowerRun") startRun(writer, token.kind === "upperRun" ? "upper" : "lower");
  else if (token.kind === "caseEnd") startRun(writer, "none");
  else return false;
  return true;
}

/** The replacement written for one match, or null when a token is invalid or names a missing group. */
export function expandReplacement(tokens: readonly ReplacementToken[], found: MatchInText): string | null {
  const writer: Writer = { written: [], run: [], runMode: "none", nextMode: "none" };
  const complete = tokens.every((token) => {
    if (appliedCase(writer, token)) return true;
    const text = tokenText(token, found);
    if (text !== null) write(writer, text);
    return text !== null;
  });
  endRun(writer);
  return complete ? writer.written.join("") : null;
}
