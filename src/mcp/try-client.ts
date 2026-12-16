// A minimal MCP client: starts the recovery-coach MCP server as a child process (exactly like
// Claude Desktop or Claude Code would), then lists and calls what it offers.
// Run with: npm run mcp:try
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { fileURLToPath } from "node:url";

const tsx = fileURLToPath(new URL("../../node_modules/tsx/dist/cli.mjs", import.meta.url));
const server = fileURLToPath(new URL("./server.ts", import.meta.url));

const client = new Client({ name: "try-client", version: "0.1.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [tsx, server] }));

const text = (content: unknown[]) =>
  content.map((c) => (c as { type: string; text?: string }).text ?? `[${(c as { type: string }).type}]`).join("\n");

// What the server offers. A client sends these lists to the model (tools) or shows them to the user.
const { tools } = await client.listTools();
console.log("Tools:", tools.map((t) => t.name).join(", "));
const { resources } = await client.listResources();
console.log("Resources:", resources.map((r) => r.uri).join(", "));
const { prompts } = await client.listPrompts();
console.log("Prompts:", prompts.map((p) => p.name).join(", "));

// Call a tool the way a model would: by name, with JSON arguments matching its input schema.
const overview = await client.callTool({ name: "get_data_overview", arguments: {} });
console.log("\nget_data_overview →", text(overview.content as unknown[]));

const { last_date } = JSON.parse(text(overview.content as unknown[])) as { last_date: string | null };
if (last_date) {
  const baseline = await client.callTool({ name: "compare_to_baseline", arguments: { date: last_date, baseline_days: 30 } });
  console.log(`\ncompare_to_baseline(${last_date}) →`, text(baseline.content as unknown[]).slice(0, 400), "…");
}

// Invalid input is rejected by the server's Zod schema before the tool runs.
const bad = await client.callTool({ name: "get_daily_metrics", arguments: { start_date: "last week" } });
console.log("\nInvalid input → isError:", bad.isError, "|", text(bad.content as unknown[]).slice(0, 160));

// Resources are read, not called.
const resource = await client.readResource({ uri: "whoop://daily-metrics" });
const days = JSON.parse((resource.contents[0] as { text: string }).text) as unknown[];
console.log(`\nwhoop://daily-metrics → ${days.length} days`);

// Prompts expand into messages the client puts in front of the model.
const prompt = await client.getPrompt({ name: "weekly_review", arguments: { focus: "sleep" } });
console.log("\nweekly_review prompt →", text(prompt.messages.map((m) => m.content)).slice(0, 200), "…");

await client.close();
