import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

function toStringEnv(env) {
  return Object.fromEntries(Object.entries(env).filter(([, value]) => typeof value === "string"));
}

function getTextBlocks(result) {
  if (
    typeof result !== "object" ||
    result === null ||
    !("content" in result) ||
    !Array.isArray(result.content)
  ) {
    return "";
  }

  return result.content
    .filter((item) => item?.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n\n");
}

function extractEntryId(text) {
  const match = text.match(/Entry ID: ([^\r\n]+)/);
  return match?.[1]?.trim() ?? null;
}

test("mcp server stores a conversation and fetches it by exact id", async (t) => {
  if (!process.env.DATABASE_URL) {
    t.skip("Set DATABASE_URL to run the MCP integration test.");
  }

  const threadId = `mcp-test-${randomUUID()}`;
  const projectName = process.env.PROJECT_NAME ?? "mcp-test-project";
  const featureName = process.env.FEATURE_NAME ?? "general";
  const command = process.execPath;
  const transport = new StdioClientTransport({
    command,
    args: ["dist/mcp-server.js"],
    cwd: process.cwd(),
    env: toStringEnv({
      ...process.env,
      DATABASE_URL: process.env.DATABASE_URL,
      PROJECT_NAME: projectName,
      FEATURE_NAME: featureName,
      CODEX_THREAD_ID: threadId,
      MEMORY_SCHEMA_NAME: process.env.MEMORY_SCHEMA_NAME ?? "public"
    }),
    stderr: "inherit"
  });
  const client = new Client({ name: "project-context-memory-mcp-test", version: "0.1.0" });

  try {
    await client.connect(transport);

    const tools = await client.listTools();
    const toolNames = tools.tools.map((tool) => tool.name);
    assert.ok(toolNames.includes("get_memory_by_id"));
    assert.ok(toolNames.includes("store_conversation"));

    const storeResult = await client.callTool({
      name: "store_conversation",
      arguments: {
        conversation: [
          {
            role: "user",
            content: "How should we handle renewals?"
          },
          {
            role: "assistant",
            content: "Validate before invoice creation."
          }
        ],
        projectName,
        featureName,
        threadId,
        conversationTitle: "Integration Test Conversation",
        tags: ["integration-test", "renewal"]
      }
    });

    const storeText = getTextBlocks(storeResult);
    const entryId = extractEntryId(storeText);
    assert.ok(entryId, "Expected store_conversation to return an Entry ID");

    const getByIdResult = await client.callTool({
      name: "get_memory_by_id",
      arguments: {
        id: entryId
      }
    });

    const memoryText = getTextBlocks(getByIdResult);
    assert.match(memoryText, new RegExp(entryId));
    assert.match(memoryText, /Integration Test Conversation/);
    assert.match(memoryText, new RegExp(projectName));
  } finally {
    await transport.close();
  }
});
