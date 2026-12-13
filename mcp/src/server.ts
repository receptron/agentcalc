import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { MAX_INPUT_CELLS, MAX_OUTPUT_CELLS } from "./limits.ts";
import { calculateSheetShape, describeFunctionShape, evaluateFormulaShape, listFunctionsShape } from "./schemas.ts";
import { ToolInputError } from "./toolInputError.ts";
import type { CalculationReply } from "./calculation.ts";
import type { CalculationPool } from "./calculationPool.ts";
import type { CalculateSheetInput, EvaluateFormulaInput } from "./schemas.ts";
import { describeFunction } from "./tools/describeFunction.ts";
import { listFunctions } from "./tools/listFunctions.ts";

export const SERVER_NAME = "agentcalc-mcp";
/** Kept equal to package.json's version by a test. */
export const SERVER_VERSION = "0.3.0";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const textResult = (text: string, isError: boolean): CallToolResult => ({ content: [{ type: "text", text }], ...(isError ? { isError } : {}) });

/** A handler's answer as JSON text; a ToolInputError as a tool error the model can act on. Anything else is a bug and propagates. */
export const runTool =
  <Input>(handler: (input: Input) => unknown) =>
  (input: Input): CallToolResult => {
    try {
      return textResult(JSON.stringify(handler(input)), false);
    } catch (error) {
      if (error instanceof ToolInputError) return textResult(error.message, true);
      throw error;
    }
  };

/** A worker's reply as a tool result: a refusal (an input, time or memory limit) as a tool error the model can act on. A failure is a bug and throws. */
export const replyResult = (reply: CalculationReply): CallToolResult => {
  if (reply.kind === "answer") return textResult(JSON.stringify(reply.answer), false);
  if (reply.kind === "refused") return textResult(reply.message, true);
  throw new Error(`agentcalc-mcp failed: ${reply.message}`);
};

const EVALUATE_DESCRIPTION = [
  "Evaluate one Excel-compatible formula with agentcalc and answer its value, or the 2-D array it spills.",
  'Optional context: `cells` ({"A1": 2, "A2": "=A1*3"}) on one sheet, or `sheets` for cross-sheet references.',
  'A computed error is {"error": "#DIV/0!"}; a blank is null.',
].join(" ");

const CALCULATE_DESCRIPTION = [
  "Calculate whole sheets with agentcalc: give cells by A1 address (numbers, text, TRUE/FALSE, or formulas starting with =),",
  `answer every given cell's computed value and the spilled cells, plus the engine's error messages. At most ${MAX_INPUT_CELLS} cells in; spilled cells are cut once the answer holds ${MAX_OUTPUT_CELLS}.`,
].join(" ");

/** The server, its calculating tools running in `pool`'s workers. */
export const createServer = (pool: CalculationPool): McpServer => {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  server.registerTool(
    "evaluate_formula",
    { description: EVALUATE_DESCRIPTION, inputSchema: evaluateFormulaShape, annotations: READ_ONLY },
    async (input: EvaluateFormulaInput) => replyResult(await pool.run({ tool: "evaluate_formula", input })),
  );
  server.registerTool(
    "calculate_sheet",
    { description: CALCULATE_DESCRIPTION, inputSchema: calculateSheetShape, annotations: READ_ONLY },
    async (input: CalculateSheetInput) => replyResult(await pool.run({ tool: "calculate_sheet", input })),
  );
  server.registerTool(
    "list_functions",
    {
      description: "List the functions agentcalc's formulas may call, by category; filter by category or part of a name.",
      inputSchema: listFunctionsShape,
      annotations: READ_ONLY,
    },
    runTool(listFunctions),
  );
  server.registerTool(
    "describe_function",
    {
      description:
        "Look up one agentcalc function: its canonical name, category, the bounds on its argument count (maxArgs null: no upper bound), a one-line description and a documentation link; close names when it is unknown.",
      inputSchema: describeFunctionShape,
      annotations: READ_ONLY,
    },
    runTool(describeFunction),
  );
  return server;
};
