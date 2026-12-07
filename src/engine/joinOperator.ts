/**
 * The text an operand of Excel's `&` joins as.
 *
 * A `&` expression runs as a JavaScript string sum, which would write a number as JavaScript does
 * (`0.30000000000000004`, `1e+21`). Each operand is passed through `JOIN_CALL` instead, so a number
 * is written as General writes it (generalNumberText.ts). Each join is passed through `CUT_CALL`,
 * bound to `cutToTextCap`, which cuts it to Excel's text cap as `&` does (textLengthCap.ts).
 */

import { generalNumberText } from "./generalNumberText";

export const JOIN_CALL = "__text";
export const CUT_CALL = "__cut";

const JOIN_CALL_NAME = new RegExp(`\\b(?:${JOIN_CALL}|${CUT_CALL})(?=\\()`, "g");

/** `expr` with the name of each join call taken out, for the concatenation allowlist. */
export const withoutJoinCalls = (expr: string): string => expr.replace(JOIN_CALL_NAME, "");

/** `operand` passed through the join call. */
export const joinCall = (operand: string): string => `${JOIN_CALL}(${operand})`;

/** `operands` (already JavaScript) joined left to right, each join cut to the cap as `&` cuts it. */
export const cutJoins = (operands: string[]): string => operands.reduce((joined, operand) => `${CUT_CALL}(${joined}+${joinCall(operand)})`, '""');

/** The function bound to `JOIN_CALL` when an expression runs: a number as General writes it,
 *  anything else as JavaScript joins it. */
export const joinOperator = (value: unknown): string => (typeof value === "number" ? generalNumberText(value) : String(value));
