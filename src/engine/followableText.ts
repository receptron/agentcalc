/**
 * Whether a call's text may be followed to the reference it passes on, read from the text alone before
 * anything in it is evaluated: every function it calls is a steady built-in (one answering alike each time,
 * not one taking a function), and every bare word is a cell, a column beside `:`, a logical value, a sheet
 * name or a name an enclosing LET binds. A bare function name (`MAP(1,10,RANDBETWEEN)`), a parameter, a
 * workbook name or a user's function may answer anew or stand for a function, so the call is not followed.
 * Pure.
 */

import { formulaTokens, isOther, isWhitespace, type FormulaToken } from "./formulaTokens";

// Each calls a function it is handed, which the text cannot tell steady from not.
const TAKES_FUNCTIONS: ReadonlySet<string> = new Set(["LAMBDA", "MAP", "REDUCE", "SCAN", "BYROW", "BYCOL", "MAKEARRAY"]);
const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i;
const COLUMN = /^\$?[A-Z]{1,3}$/i;
const LOGICAL = /^(?:TRUE|FALSE)$/i;
const OPENERS: ReadonlySet<string> = new Set(["(", "{"]);
const CLOSERS: ReadonlySet<string> = new Set([")", "}"]);
const ARGUMENTS_PER_BINDING = 2;

/** One open bracket: whether it opens a LET's arguments, which argument is being read, and the names
 *  bound so far (a name counts once its value is read). */
interface Frame {
  isLet: boolean;
  argument: number;
  pending: string | null;
  bound: Set<string>;
}

/** Whether the function named `name` (upper case) answers alike each time and takes no function. */
export type IsSteadyFunction = (name: string) => boolean;

interface Walk {
  tokens: FormulaToken[];
  frames: Frame[];
  isSteady: IsSteadyFunction;
}

const wordAt = (walk: Walk, at: number): string => (walk.tokens[at]?.kind === "word" ? (walk.tokens[at]?.text ?? "").toUpperCase() : "");

const isBound = (walk: Walk, name: string): boolean => walk.frames.some((frame) => frame.bound.has(name.replace(/\$/g, "")));

/** Whether the word at `at` stands where LET names a binding: a whole even argument followed by `,`. */
function isBindingName(walk: Walk, at: number): boolean {
  const frame = walk.frames.at(-1);
  if (!frame?.isLet || frame.argument % ARGUMENTS_PER_BINDING !== 0) return false;
  const before = walk.tokens[at - 1];
  return isOther(walk.tokens[at + 1], ",") && (isOther(before, "(") || isOther(before, ","));
}

/** Whether the bare word at `at` reads no function and nothing that may answer anew. */
function bareWordIsSteady(walk: Walk, at: number): boolean {
  const word = wordAt(walk, at);
  if (CELL.test(word) || LOGICAL.test(word) || isOther(walk.tokens[at + 1], "!")) return true;
  const besideRange = isOther(walk.tokens[at - 1], ":") || isOther(walk.tokens[at + 1], ":");
  if (besideRange && COLUMN.test(word)) return true;
  if (!isBindingName(walk, at)) return isBound(walk, word);
  const frame = walk.frames.at(-1);
  if (frame) frame.pending = word;
  return true;
}

/** Moves `walk` past the bracket or comma at `at`. */
function stepPunctuation(walk: Walk, at: number): void {
  const text = walk.tokens[at]?.text ?? "";
  if (OPENERS.has(text)) walk.frames.push({ isLet: text === "(" && wordAt(walk, at - 1) === "LET", argument: 0, pending: null, bound: new Set() });
  if (CLOSERS.has(text)) walk.frames.pop();
  const frame = walk.frames.at(-1);
  if (text !== "," || !frame) return;
  if (frame.isLet && frame.pending !== null && frame.argument % ARGUMENTS_PER_BINDING === 1) {
    frame.bound.add(frame.pending);
    frame.pending = null;
  }
  frame.argument += 1;
}

/** Whether the token at `at` keeps the text steady, moving `walk` past it. */
function tokenIsSteady(walk: Walk, at: number): boolean {
  const token = walk.tokens[at];
  if (token?.kind !== "word") {
    stepPunctuation(walk, at);
    return true;
  }
  if (!isOther(walk.tokens[at + 1], "(")) return bareWordIsSteady(walk, at);
  const name = token.text.toUpperCase();
  return walk.isSteady(name) && !TAKES_FUNCTIONS.has(name);
}

/** Whether `text` may be followed without being evaluated first; `isSteady` tells the built-ins that
 *  answer alike each time. */
export function mayBeFollowed(text: string, isSteady: IsSteadyFunction): boolean {
  const walk: Walk = { tokens: formulaTokens(text).filter((token) => !isWhitespace(token)), frames: [], isSteady };
  return walk.tokens.every((_token, at) => tokenIsSteady(walk, at));
}
