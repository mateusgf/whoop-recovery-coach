# Recovery Coach

A backend that pulls your Whoop data and uses Claude to write a daily readiness report.
It's a learning project for the Claude Node SDK (`@anthropic-ai/sdk`).

## Setup

1. **Node 22** (pinned in `.nvmrc`; Node 20.0 breaks `tsx`):
   ```bash
   nvm use
   ```
2. **Whoop app**: create one at <https://developer-dashboard.whoop.com>, set the redirect URI to
   `http://localhost:3000/auth/whoop/callback`, and enable the scopes `read:recovery`, `read:cycles`,
   `read:workout`, `read:sleep`, `read:profile`, plus `offline`.
3. **Env**: `cp .env.example .env` and fill in `ANTHROPIC_API_KEY`, `WHOOP_CLIENT_ID`, `WHOOP_CLIENT_SECRET`.
4. Install and run both apps (two terminals):
   ```bash
   npm install && npm run dev                # API (Fastify) on :3000
   cd web && npm install && npm run dev      # Dashboard (Next.js) on :3001
   ```

## Try it

1. Open <http://localhost:3000/auth/whoop> in a browser and approve access.
2. Open the dashboard at <http://localhost:3001> and press **Sync Whoop**.

The Next.js app proxies `/api/*` to Fastify (see `web/next.config.ts`), so the browser never talks
to port 3000 directly.

| Endpoint | What it does |
|---|---|
| `POST /sync?days=30` | Pulls Whoop data into `data/whoop.json` |
| `GET /days` | The compact per-day rows Claude sees |
| `GET /readiness` | Today's report: the saved one if it exists, otherwise generated and saved |
| `GET /readiness?refresh=true&effort=high` | Forces a new Claude call (`effort`: low · medium · high · xhigh · max) |
| `GET /readiness/stream?effort=medium` | Same, streamed as Server-Sent Events: `thinking`, `partial`, `done`, `error` |
| `GET /reports` · `GET /reports/:date` | Saved report dates · one saved report |

Reports are saved to `data/reports/YYYY-MM-DD.json`.

## Layout

```
src/
  server.ts            Fastify app + error mapping (Anthropic typed errors → HTTP)
  config.ts            env validation (zod)
  store.ts             JSON-file persistence in ./data (tokens + synced data)
  whoop/oauth.ts       OAuth 2.0 flow + automatic token refresh
  whoop/client.ts      paginated Whoop v2 API fetches
  whoop/types.ts       Whoop record shapes
  coach/metrics.ts     raw records → daily rows + baseline mean/SD (math in code, not in the LLM)
  coach/readiness.ts   ← the Claude call
  routes/              /auth/whoop, /sync, /days, /readiness, /reports
web/                   Next.js 16 dashboard using Fragments UI (@fragments-sdk/ui) + recharts
  app/theme.scss         Fragments seed values; this SCSS entry is what defines the --fui-* tokens
  components/            Dashboard, ReportView, ThinkingPanel, TrendCharts
  lib/useReadinessStream.ts  EventSource hook for the SSE stream
```

## Claude SDK features used so far (`coach/readiness.ts`)

| Feature | Where |
|---|---|
| Structured outputs (`messages.parse` + Zod) | `ReadinessReport` schema → typed `parsed_output` |
| Adaptive thinking + `effort` | `thinking: { type: "adaptive" }`, `output_config.effort` |
| Prompt caching | Two breakpoints: system prompt, and the 30-day history (stable within a day) |
| Streaming | `client.beta.messages.stream` → `thinking` / `text` events → SSE to the browser |
| Partial JSON | `partialParse` turns the half-streamed structured output into an object |
| Thinking summaries | `thinking.display: "summarized"`, shown in the dashboard |
| Refusal fallbacks | `fallbacks: "default"` (beta) |
| Stop reasons | `refusal` / `max_tokens` checked before reading output |
| Typed errors | `Anthropic.RateLimitError` etc. in `server.ts` |

## Next phases

- **Coach chat with tools**: `betaZodTool` + `toolRunner` with `getSleep`, `getWorkouts`, `compareToBaseline`
- **Webhooks**: Whoop pings `/webhooks/whoop` when new sleep is scored → auto-generate the report
- **Code execution**: correlations and charts
- **Batches**: weekly summaries at 50% cost
- **Evals**: fixed scenarios to catch regressions when you change the prompt
