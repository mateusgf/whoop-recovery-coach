// An MCP server that exposes the coach's Whoop tools to any MCP client (Claude Desktop, Claude Code, …).
// The client starts this file as a child process and talks JSON-RPC over stdin/stdout ("stdio" transport).
//
// It reuses the exact tools the coach chat uses (coach/tools.ts); only the wrapping differs:
//   chat.ts      tool → betaZodTool → Claude API, run inside our Fastify process
//   this file    tool → registerTool → MCP, run when an MCP client asks for it
//
// It reads the same ./data files as the API, so press "Sync Whoop" in the dashboard to refresh them.
// It never calls Claude itself: the MCP client brings the model. That's why it needs no API key.
//
// Rule for stdio servers: stdout carries the protocol, so never console.log here. Use console.error.
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { coachTools, loadCoachData } from "../coach/tools.js";

const json = (value: unknown) => JSON.stringify(value, null, 2);

function createServer(): McpServer {
  const server = new McpServer({ name: "recovery-coach", version: "0.1.0" });

  // 1. Tools: actions the model decides to call. Same names, descriptions and Zod schemas as the chat.
  for (const tool of coachTools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        // Hints for the client: these tools only read local data, so it can skip confirmation prompts.
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
      async (input: unknown) => {
        // Load per call (not at startup), so a sync in the dashboard shows up without a restart.
        const { result } = await tool.run(input, await loadCoachData());
        return { content: [{ type: "text" as const, text: json(result) }] };
      },
    );
  }

  // 2. Resources: data the user (or client) attaches as context, like a file. Not called by the model.
  server.registerResource(
    "daily-metrics",
    "whoop://daily-metrics",
    {
      title: "Daily metrics (all synced days)",
      description: "One row per day: recovery, HRV, resting HR, sleep, strain and workouts.",
      mimeType: "application/json",
    },
    async (uri) => {
      const { rows } = await loadCoachData();
      return { contents: [{ uri: uri.href, mimeType: "application/json", text: json(rows) }] };
    },
  );

  // 3. Prompts: reusable, user-picked templates (shown as slash commands in Claude Code / Desktop).
  server.registerPrompt(
    "weekly_review",
    {
      title: "Weekly recovery review",
      description: "Review the last 7 days of recovery, sleep and training against your own baseline.",
      argsSchema: z.object({
        focus: z.string().optional().describe('Something to focus on, e.g. "sleep" or "my long run on Sunday"'),
      }),
    },
    ({ focus }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              "Review my last 7 days of Whoop data. Use the recovery-coach tools: start with get_data_overview, " +
              "then get_daily_metrics for the week, and compare_to_baseline for the days that stand out. " +
              "Summarise what went well, what didn't, and one or two concrete changes for next week. " +
              "Cite dates and values, and don't diagnose medical conditions." +
              (focus ? `\n\nFocus especially on: ${focus}` : ""),
          },
        },
      ],
    }),
  );

  return server;
}

// serveStdio picks the protocol era from the client's first message and serves one server instance
// for the whole connection. The process exits when the client closes stdin.
serveStdio(createServer, { onerror: (error) => console.error("[recovery-coach mcp]", error) });
