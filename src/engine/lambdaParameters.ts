/** A LAMBDA's parameters: `[y]` is an optional one, which a call may leave out at the end. */

import { stripOuterParens } from "./outerParens";
import { isValidName, OMITTED_ARGUMENT } from "./boundNames";

export interface Parameter {
  name: string;
  optional: boolean;
}

const OPTIONAL = /^\[\s*([^\]]*?)\s*\]$/;

/** The parameter `written` declares (`x`, or `[x]` for an optional one), or null when its name is not valid. */
export function parameterOf(written: string): Parameter | null {
  const optionalName = OPTIONAL.exec(written.trim())?.[1];
  const name = optionalName ?? written.trim();
  return isValidName(name) ? { name, optional: optionalName !== undefined } : null;
}

export const isValidParameter = (written: string): boolean => parameterOf(written) !== null;

/** The most arguments LAMBDA takes: its parameters and the calculation, as Excel's limit of 253 parameters. */
export const LAMBDA_MOST_ARGUMENTS = 254;

/** Whether a LAMBDA has more parameters than LAMBDA takes, which only its call could otherwise get past. */
export const exceedsLambdaArguments = (parameters: readonly Parameter[]): boolean => parameters.length + 1 > LAMBDA_MOST_ARGUMENTS;

/** The parameter as a LAMBDA writes it. */
export const writtenParameter = ({ name, optional }: Parameter): string => (optional ? `[${name}]` : name);

/** Whether a call may give `count` arguments: no more than there are parameters, and every one left out optional. */
export const acceptsArgumentCount = (parameters: readonly Parameter[], count: number): boolean =>
  count >= 0 && count <= parameters.length && parameters.slice(count).every((parameter) => parameter.optional);

/** Whether `text` is an omitted parameter, however many brackets its binding put around it. */
export const isOmittedText = (text: string): boolean => stripOuterParens(text).toUpperCase() === OMITTED_ARGUMENT;
