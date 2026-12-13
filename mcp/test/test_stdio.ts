// The built server, spawned as a client would spawn it, over stdio with the SDK's own client.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";

const BUILT_SERVER = fileURLToPath(new URL("../dist/main.js", import.meta.url));

const client = new Client({ name: "agentcalc-mcp-test", version: "0.0.0" });

const callText = async (name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> => {
  const result = CallToolResultSchema.parse(await client.callTool({ name, arguments: args }));
  const [first] = result.content;
  assert.ok(first?.type === "text", `${name} answered no text`);
  return { text: first.text, isError: result.isError === true };
};

const callJson = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
  const { text, isError } = await callText(name, args);
  assert.equal(isError, false, text);
  return JSON.parse(text);
};

describe("agentcalc-mcp over stdio", () => {
  before(async () => {
    assert.ok(existsSync(BUILT_SERVER), `${BUILT_SERVER} is missing: run yarn build first`);
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [BUILT_SERVER] }));
  });
  after(() => client.close());

  it("lists the four tools, each read-only", async () => {
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map(({ name }) => name).toSorted(), ["calculate_sheet", "describe_function", "evaluate_formula", "list_functions"]);
    tools.forEach((tool) => assert.equal(tool.annotations?.readOnlyHint, true, tool.name));
  });

  it("evaluate_formula", async () => {
    assert.deepEqual(await callJson("evaluate_formula", { formula: "=SUM(A1:A3)", cells: { A1: 1, A2: 2, A3: 3 } }), {
      sheet: "Sheet1",
      at: "B4",
      value: 6,
      spilled: false,
      truncated: false,
    });
  });

  it("calculate_sheet", async () => {
    const answer = await callJson("calculate_sheet", { sheets: [{ name: "S", cells: { A1: 4, B1: "=A1*A1", C1: "=1/0" } }] });
    assert.deepEqual(answer, {
      sheets: [{ name: "S", cells: { A1: 4, B1: 16, C1: { error: "#DIV/0!" } }, errors: [{ cell: "C1", message: "Division by zero" }] }],
      truncated: false,
    });
  });

  it("list_functions", async () => {
    const answer = await callJson("list_functions", { query: "xlookup" });
    assert.deepEqual(answer, { total: 1, categories: { "Lookup & Reference": ["XLOOKUP"] } });
  });

  it("describe_function", async () => {
    const answer = await callJson("describe_function", { name: "xlookup" });
    assert.ok(typeof answer === "object" && answer !== null && "category" in answer && "name" in answer);
    assert.ok("minArgs" in answer && "maxArgs" in answer);
    assert.deepEqual([answer.name, answer.category, answer.minArgs, answer.maxArgs], ["XLOOKUP", "Lookup & Reference", 3, 6]);
  });

  it("answers a bad input as a tool error, whether the schema or the handler refuses it", async () => {
    const schema = await callText("evaluate_formula", { formula: 42 });
    assert.equal(schema.isError, true);
    const handler = await callText("calculate_sheet", { sheets: [{ name: "S", cells: { "Sheet1!A1": 1 } }] });
    assert.deepEqual(handler, { text: '"Sheet1!A1" is not a plain A1 address such as B7 (no $, no sheet name)', isError: true });
  });
});
