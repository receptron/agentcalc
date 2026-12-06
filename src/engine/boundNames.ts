/** Which names a LET or a LAMBDA's parameters may bind. */

const NAME = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const CELL_LIKE = /^[A-Za-z]{1,3}\d+$/;
// R1C1 notation: R and C alone, and with a row or column number (RC, R1, C1, R1C, RC1, R1C1).
const R1C1_LIKE = /^(?:R\d*)?(?:C\d*)?$/i;
const LOGICAL = /^(?:true|false)$/i;

/** The calls the engine writes for a bound name: a value held for it, and a LAMBDA parameter left out. */
export const HELD_VALUE = "LET.VALUE";
export const OMITTED_ARGUMENT = "LAMBDA.OMITTED()";
/** The call the engine writes for a call of a value that is no function. */
export const CALLED_VALUE = "LAMBDA.CALLED";
export const ENGINE_NAMES: ReadonlySet<string> = new Set([HELD_VALUE, OMITTED_ARGUMENT.replace("()", ""), CALLED_VALUE]);

/** Whether `name` may be bound: letters, digits, `_` and `.`, starting with a letter or `_`, and not a cell
 *  reference in A1 or R1C1 notation, a logical value, or a call the engine writes. */
export const isValidName = (name: string): boolean =>
  NAME.test(name) && !CELL_LIKE.test(name) && !R1C1_LIKE.test(name) && !LOGICAL.test(name) && !ENGINE_NAMES.has(name.toUpperCase());
