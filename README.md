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
4. `npm install && npm run dev`

## Try it

1. Open <http://localhost:3000/auth/whoop> in a browser and approve access.
2. `curl -X POST "localhost:3000/sync?days=30"` pulls 30 days into `data/whoop.json`.
3. `curl localhost:3000/days` shows the compact per-day rows Claude will see.
4. `curl localhost:3000/readiness` returns Claude's structured readiness report.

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
  routes/              /auth/whoop, /sync, /days, /readiness
```

## Claude SDK features used so far (`coach/readiness.ts`)

| Feature | Where |
|---|---|
| Structured outputs (`messages.parse` + Zod) | `ReadinessReport` schema → typed `parsed_output` |
| Adaptive thinking + `effort` | `thinking: { type: "adaptive" }`, `output_config.effort` |
| Prompt caching | `cache_control` on the system prompt; check `usage.cache_read_input_tokens` in logs |
| Refusal fallbacks | `fallbacks: "default"` (beta) |
| Stop reasons | `refusal` / `max_tokens` checked before reading output |
| Typed errors | `Anthropic.RateLimitError` etc. in `server.ts` |

## Next phases

- **Streaming**: stream the report over SSE (`client.messages.stream`)
- **Coach chat with tools**: `betaZodTool` + `toolRunner` with `getSleep`, `getWorkouts`, `compareToBaseline`
- **Webhooks**: Whoop pings `/webhooks/whoop` when new sleep is scored → auto-generate the report
- **Code execution**: correlations and charts
- **Batches**: weekly summaries at 50% cost
- **Evals**: fixed scenarios to catch regressions when you change the prompt
