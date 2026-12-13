import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { replyResult, runTool, SERVER_VERSION } from "../src/server.ts";
import { ToolInputError } from "../src/toolInputError.ts";

describe("runTool", () => {
  it("answers a handler's result as JSON text", () => {
    assert.deepEqual(runTool(() => ({ value: 3 }))({}), { content: [{ type: "text", text: '{"value":3}' }] });
  });

  it("answers a ToolInputError as a tool error carrying its message", () => {
    const failing = runTool(() => {
      throw new ToolInputError("give A1");
    });
    assert.deepEqual(failing({}), { content: [{ type: "text", text: "give A1" }], isError: true });
  });

  it("lets any other error propagate, so a bug is not reported as the caller's mistake", () => {
    const broken = runTool(() => {
      throw new TypeError("bug");
    });
    assert.throws(() => broken({}), TypeError);
  });
});

describe("replyResult", () => {
  it("answers an answer as JSON text and a refusal as a tool error", () => {
    assert.deepEqual(replyResult({ kind: "answer", answer: [1] }), { content: [{ type: "text", text: "[1]" }] });
    assert.deepEqual(replyResult({ kind: "refused", message: "stopped" }), { content: [{ type: "text", text: "stopped" }], isError: true });
  });

  it("throws on a failure, so a bug is not reported as the caller's mistake", () => {
    assert.throws(() => replyResult({ kind: "failure", message: "boom" }), /agentcalc-mcp failed: boom/);
  });
});

describe("SERVER_VERSION", () => {
  it("is package.json's version", () => {
    const manifest: unknown = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    assert.ok(typeof manifest === "object" && manifest !== null && "version" in manifest);
    assert.equal(manifest.version, SERVER_VERSION);
  });
});
