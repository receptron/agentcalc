/**
 * Spreadsheet Engine
 *
 * Framework-agnostic spreadsheet calculation engine. This barrel is the plugin's own, wide on purpose and never
 * published; other projects import the curated surface in publicApi.ts (`@gui-chat-plugin/spreadsheet/engine`).
 */

// Export types
export * from "./types";

// Export utilities
export * from "./parser";
export * from "./condition";
export * from "./date-locale";
export * from "./cellEmpty";
export * from "./datedif";
export * from "./formatter";
export * from "./translateFormula";
export * from "./formulaError";
export * from "./spreadsheet-errors";
export * from "./evaluator";
export * from "./evaluatorContext";
export * from "./expressionText";
export * from "./calculator";
export * from "./normalizeData";
export * from "./formulaRefs";
export * from "./cellBuilder";
export * from "./responseDecoder";
export * from "./jsonCellLocator";

// Export function registry
export * from "./registry";
export * from "./criteriaMatching";
export * from "./elementwiseFunctions";

// Load all built-in functions
import "./functions";

// Export main SpreadsheetEngine class
export { SpreadsheetEngine } from "./engine";
