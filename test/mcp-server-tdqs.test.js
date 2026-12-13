const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const mcpPath = path.join(__dirname, "..", "mcp", "mac-deck-mcp.js");

test("Bundled MCP Server (mcp/mac-deck-mcp.js) — Protocol & TDQS Schema Quality", async (t) => {
  const input = [
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }),
    JSON.stringify({ jsonrpc: "2.0", id: 3, method: "prompts/list", params: {} }),
  ].join("\n") + "\n";

  const proc = spawnSync(process.execPath, [mcpPath], { input, encoding: "utf8" });
  assert.equal(proc.status, 0);
  const responses = proc.stdout.trim().split("\n").map((l) => JSON.parse(l));
  const [initRes, toolsRes, promptsRes] = responses;

  await t.test("exposes MCP 2025-11-25 protocolVersion and comprehensive server instructions", () => {
    assert.equal(initRes.result.protocolVersion, "2025-11-25");
    assert.ok(initRes.result.instructions && initRes.result.instructions.length > 200);
    assert.equal(promptsRes.result.prompts.length, 1);
  });

  await t.test("enforces strict deck_<verb>_<noun> naming, disambiguation guidance, annotations, and outputSchema across all 7 tools", () => {
    const tools = toolsRes.result.tools;
    assert.equal(tools.length, 7);
    for (const tool of tools) {
      // Strict deck_<verb>_<noun> naming (at least 3 underscore-separated segments)
      assert.match(tool.name, /^deck_[a-z]+_[a-z_]+$/, `Tool ${tool.name} must follow deck_<verb>_<noun>`);
      assert.ok(tool.description.includes("Use this"), `Tool ${tool.name} missing positive routing guidance`);
      assert.ok(tool.description.includes("Do NOT use"), `Tool ${tool.name} missing negative disambiguation guidance`);
      assert.ok(tool.annotations && typeof tool.annotations.readOnlyHint === "boolean", `Tool ${tool.name} missing annotations`);
      assert.equal(tool.annotations.openWorldHint, false);
      assert.equal(tool.inputSchema.additionalProperties, false, `Tool ${tool.name} inputSchema must forbid additionalProperties`);
      assert.ok(tool.outputSchema && tool.outputSchema.type === "object", `Tool ${tool.name} missing outputSchema`);
    }
  });
});
