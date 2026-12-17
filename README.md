# Recovery Coach

A personal coach for your [Whoop](https://www.whoop.com) data, built to learn the Claude Node SDK
(`@anthropic-ai/sdk`). It syncs your recovery, sleep, strain and workouts, then uses Claude to:

- write a **daily readiness report**: a structured report that can stream live to the dashboard
- answer questions in a **coach chat**: an agent that calls tools to look up the data before it answers,
  and remembers the goals and context between chats
- serve the same tools over **MCP**, so Claude Desktop or Claude Code can query personal Whoop data directly

It's two apps: a Fastify API that talks to Whoop and Claude, and a Next.js dashboard.
It runs locally for a single user.

## Requirements

- A Whoop membership and a Whoop developer app (free)
- An Anthropic API key. A report costs about 3¢, and a chat question about 5–7¢.
- Node 26 (pinned in `.nvmrc`), for example through [nvm](https://github.com/nvm-sh/nvm)

## Setup

1. **Whoop app**: create one at <https://developer-dashboard.whoop.com>.
   - Set the redirect URI to `http://localhost:3000/auth/whoop/callback`.
   - Enable the scopes `read:recovery`, `read:cycles`, `read:workout`, `read:sleep`, `read:profile` and `offline`.
2. **Env**: run `cp .env.example .env`, then fill in `ANTHROPIC_API_KEY`, `WHOOP_CLIENT_ID` and `WHOOP_CLIENT_SECRET`.
3. **Install and run** both apps, each in its own terminal:
   ```bash
   # Terminal 1: API (Fastify) on http://localhost:3000
   nvm use && npm install && npm run dev
   ```
   ```bash
   # Terminal 2: dashboard (Next.js) on http://localhost:3001
   cd web && nvm use && npm install && npm run dev
   ```

## Try it

1. Open <http://localhost:3001> and press **Connect Whoop**, then approve access on Whoop's page.
2. Press **Sync Whoop** to pull the last 30 days. Today's report is generated and saved, which takes a few seconds.
   Press **Regenerate report** to watch a new one stream in, with Claude's thinking shown live.
3. Open <http://localhost:3001/coach> and ask the coach something, such as "why was my recovery low on Tuesday?".

## API

The dashboard proxies `/api/*` to Fastify (see `web/next.config.ts`), so the browser only talks to
port 3001. The paths below are Fastify's. Through the dashboard, put `/api` in front, for example `/api/days`.

| Endpoint | What it does |
|---|---|
| `GET /health` | Liveness check |
| `GET /auth/whoop` | Starts Whoop OAuth; the callback returns you to the dashboard |
| `POST /sync?days=30` | Pulls Whoop data (1–90 days) into `data/whoop.json` |
| `GET /days` | The compact per-day rows Claude sees |
| `GET /readiness` | Today's report: the saved one if it exists, otherwise generated and saved |
| `GET /readiness?refresh=true&effort=high` | Forces a new Claude call (`effort`: low · medium · high · xhigh · max) |
| `GET /readiness/stream?effort=medium` | Same, streamed as Server-Sent Events: `thinking`, `partial`, `done`, `error` |
| `GET /reports` · `GET /reports/:date` | Saved report dates · one saved report |
| `GET /chats` · `GET /chats/:id` | Coach conversations · one conversation as a display transcript |
| `POST /chats/messages` | `{ chat_id?, text }` → streamed reply (SSE): `chat`, `thinking`, `text`, `tool_start`, `tool_end`, `done`, `error` |

## MCP server

`src/mcp/server.ts` exposes the coach's tools to any MCP client over stdio. It reuses the same tool
definitions as the chat (`src/coach/tools.ts`), and only the wrapping differs:

| | Coach chat | MCP server |
|---|---|---|
| Adapter | `coach/chat.ts`: `betaZodTool` → Tool Runner | `mcp/server.ts`: `registerTool` (`@modelcontextprotocol/server` v2) |
| Who runs the model | This app, with `ANTHROPIC_API_KEY` | The MCP client (Claude Desktop / Claude Code) |
| Where the tools run | Inside the Fastify process | In a child process the client starts |

It offers:
- **Tools**: `get_data_overview`, `get_daily_metrics`, `get_sleep_details`, `get_workouts`,
  `compare_to_baseline` and `get_readiness_report`, all read-only
- **Resource**: `whoop://daily-metrics`, every synced day as JSON
- **Prompt**: `weekly_review`, with an optional `focus`

The server reads the same `data/` files as the API and needs no API key. To refresh its data, press
**Sync Whoop** in the dashboard.

**Try without Claude.** This runs a small MCP client (`src/mcp/try-client.ts`) that starts the
server, lists what it offers and calls a few tools:

```bash
npm run mcp:try
```

**Add it to Claude Code.** Use absolute paths, because the client starts the server outside this folder
and without nvm:

```bash
claude mcp add recovery-coach -- "$(nvm which 26.7.0)" "$PWD/node_modules/tsx/dist/cli.mjs" "$PWD/src/mcp/server.ts"
```

**Add it to Claude Desktop.** Put this in `~/Library/Application Support/Claude/claude_desktop_config.json`,
then restart Claude Desktop:

```json
{
  "mcpServers": {
    "recovery-coach": {
      "command": "/absolute/path/to/node",
      "args": ["/absolute/path/to/recovery-coach/node_modules/tsx/dist/cli.mjs", "/absolute/path/to/recovery-coach/src/mcp/server.ts"]
    }
  }
}
```

Get the Node path from `nvm which 26.7.0`. Then ask Claude something like "how did my recovery trend this
month?", or pick the `weekly_review` prompt.

## Data and security

Everything is stored as JSON in `data/`:
- Whoop OAuth tokens: `tokens.json`
- synced records: `whoop.json`
- reports: `reports/YYYY-MM-DD.json`
- chats: `chats/<id>.json`
- coach memory: `memory/memories/*.md`, notes Claude writes about the user (goals, injuries, preferences).
  They are plain Markdown, so it can be read, edited or deleted. Delete the folder to reset the coach.

`data/` and `.env` are in `.gitignore`. Never commit them.

The API has no login, because it's meant to stay on your machine. Fastify and the Next.js dev server
both listen only on localhost. Don't expose either to a network without adding authentication first.

## Layout

```
src/
  server.ts            Fastify app + error mapping (Anthropic typed errors → HTTP)
  config.ts            env validation (zod)
  store.ts             JSON-file persistence in ./data (tokens, synced data, reports, chats)
  whoop/oauth.ts       OAuth 2.0 flow + automatic token refresh
  whoop/client.ts      paginated Whoop v2 API fetches
  whoop/types.ts       Whoop record shapes
  coach/metrics.ts     raw records → daily rows + baseline mean/SD (math in code, not in the LLM)
  coach/readiness.ts   ← daily report: one structured Claude call
  coach/chat.ts        ← coach chat: agent loop with the Tool Runner (adapts the tools for Claude)
  coach/memory.ts      the memory tool's backend: files in data/memory, size-capped
  coach/tools.ts       the coach's tools, SDK-neutral: shared by the chat and the MCP server
  coach/transcript.ts  raw API history → chat display transcript
  coach/*.test.ts      unit tests, next to the code they test
  test/fixtures.ts     invented Whoop data for the tests
  mcp/server.ts        ← MCP server (stdio): the same tools + a resource and a prompt
  mcp/try-client.ts    minimal MCP client that starts the server and calls it (npm run mcp:try)
  routes/              /auth/whoop, /sync, /days, /readiness, /reports, /chats
web/                   Next.js 16 dashboard using Fragments UI (@fragments-sdk/ui) + recharts
  app/page.tsx           dashboard page (today's report + trend charts)
  app/coach/page.tsx     coach chat page
  app/theme.scss         Fragments seeds + dark surface overrides; this SCSS entry defines the --fui-* tokens
  components/            Dashboard, ReportView, ThinkingPanel, TrendCharts, AppHeader, Providers
  components/coach/      CoachChat, ChatMessage, ToolCalls
  lib/api.ts             REST client for reports, days and sync
  lib/chat.ts            chat API client + fetch-based SSE reader (POST can't use EventSource)
  lib/useReadinessStream.ts  EventSource hook for the report stream
  lib/types.ts           response types shared by the components
```

## Development

```bash
npm test                                   # API unit tests
npm run typecheck                          # API
cd web && npm run typecheck && npm run lint  # dashboard
```

Unit tests use Node's built-in test runner (`node:test`) through tsx, so there's no test framework
to install. They sit next to the code they test (`metrics.ts` → `metrics.test.ts`) and run on invented
data from `src/test/fixtures.ts`, never your real `data/`. They cover the metrics maths, the coach
tools, the chat transcript and the memory tool's path and size checks. They never call Claude or
Whoop: checking the quality of Claude's answers is a job for evals (see the roadmap).

GitHub Actions (`.github/workflows/ci.yml`) runs all of the above on every pull request and again on
`main` after a merge.

## Claude SDK features used so far

Both calls use `claude-opus-5-5`.

| Feature | Where |
|---|---|
| Structured outputs (`client.beta.messages.parse` + Zod) | `ReadinessReport` schema → typed `parsed_output` |
| Adaptive thinking + `effort` | `thinking: { type: "adaptive" }`, `output_config.effort` |
| Prompt caching | Two breakpoints: system prompt, and the 30-day history (stable within a day) |
| Streaming | `client.beta.messages.stream` → `thinking` / `text` events → SSE to the browser |
| Partial JSON | `partialParse` turns the half-streamed structured output into an object |
| Thinking summaries | `thinking.display: "summarized"`, shown in the dashboard and chat |
| Tool Runner (agent loop) | `client.beta.messages.toolRunner({ stream: true, max_iterations })` in `coach/chat.ts` |
| Typed tools | `betaZodTool` with Zod input schemas in `coach/tools.ts` |
| Parallel tool calls | Claude batches independent calls in one round; the runner returns all results together |
| Multi-turn history | Full API history (incl. thinking blocks) saved and replayed append-only |
| Automatic caching | Top-level `cache_control` caches the growing conversation across tool rounds and turns |
| Server-side fallbacks | `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`) |
| Stop reasons | `refusal` / `max_tokens` checked before reading output |
| Typed errors | `Anthropic.RateLimitError` etc. in `server.ts` |
| Memory tool | `memory_20250818` via `betaMemoryTool` + the SDK's `BetaLocalFilesystemMemoryTool`, which keeps paths inside `data/memory` |
| MCP | The same tools served over stdio with `@modelcontextprotocol/server`, plus a resource and a prompt |

## Roadmap

- **Long chats**: compaction / context editing when a conversation grows
- **Code execution**: correlations and charts computed in a sandbox
- **Files API + PDFs**: ask the coach about lab results or a training plan
- **Web search**: current guidance, with citations
- **Webhooks**: Whoop pings `/webhooks/whoop` when new sleep is scored → auto-generate the report
- **Batches**: weekly summaries at 50% cost
- **Evals**: fixed scenarios to catch regressions when you change the prompt
- **MCP connector**: let the chat call remote MCP servers through the Messages API (`mcp_servers`)
- **Agent SDK**: a command-line version of the coach
