/**
 * The forms formula text is in while defined names are written into it: a cell's formula as written, and the
 * evaluator's. Each says where its quoted text ends, how it cuts into tokens, and how cell-written text is put in it.
 */
import { evaluatorFormTokens } from "./evaluatorFormTokens";
import { formulaTokens, type FormulaToken } from "./formulaTokens";
import { EVALUATOR_QUOTES, EXCEL_QUOTES, internalLiterals, type QuoteRule } from "./stringLiterals";

export interface TextForm {
  readonly quotes: QuoteRule;
  readonly tokens: (text: string) => FormulaToken[];
  readonly fromCell: (text: string) => string;
}

/** A formula as a cell holds it. */
export const CELL_FORM: TextForm = { quotes: EXCEL_QUOTES, tokens: (text) => formulaTokens(text), fromCell: (text) => text };

/** The form the evaluator reads. */
export const EVALUATOR_FORM: TextForm = { quotes: EVALUATOR_QUOTES, tokens: evaluatorFormTokens, fromCell: internalLiterals };
