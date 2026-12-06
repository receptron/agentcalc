/**
 * Google Sheets' operator functions (ADD, EQ, UMINUS, …), each written as the expression its
 * operator forms, so a call answers exactly what the operator answers on the same operands.
 */

const BINARY_OPERATORS: Readonly<Record<string, string>> = {
  ADD: "+",
  MINUS: "-",
  MULTIPLY: "*",
  DIVIDE: "/",
  POW: "^",
  EQ: "=",
  NE: "<>",
  GT: ">",
  GTE: ">=",
  LT: "<",
  LTE: "<=",
};

const UNARY_FORMS: Readonly<Record<string, (operand: string) => string>> = {
  UMINUS: (operand) => `-(${operand})`,
  UNARY_PERCENT: (operand) => `(${operand})%`,
};

export const BINARY_OPERATOR_FUNCTIONS: readonly string[] = Object.keys(BINARY_OPERATORS);

export const UNARY_OPERATOR_FUNCTIONS: readonly string[] = Object.keys(UNARY_FORMS);

/** The expression `name` stands for over its operands, each already a literal or a lone reference;
 *  null for a name that is not an operator function or the wrong number of operands. */
export function operatorExpression(name: string, operands: readonly string[]): string | null {
  const binary = BINARY_OPERATORS[name.toUpperCase()];
  if (binary !== undefined) return operands.length === 2 ? `(${operands[0]})${binary}(${operands[1]})` : null;
  const unary = UNARY_FORMS[name.toUpperCase()];
  if (unary !== undefined) return operands.length === 1 ? unary(operands[0] ?? "") : null;
  return null;
}
