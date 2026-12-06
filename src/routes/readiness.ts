import Anthropic from "@anthropic-ai/sdk";
import type { FastifyPluginAsync } from "fastify";
import { buildDailyRows } from "../coach/metrics.js";
import { CoachError, EFFORTS, generateReadiness, MODEL, streamReadiness, type Effort, type ReadinessResult } from "../coach/readiness.js";
import { store } from "../store.js";

async function loadRows() {
  const snapshot = await store.getSnapshot();
  return snapshot ? buildDailyRows(snapshot) : [];
}

async function saveResult(date: string, result: ReadinessResult) {
  const { report, usage, thinking, effort, duration_ms } = result;
  const saved = { date, generated_at: new Date().toISOString(), model: MODEL, effort, duration_ms, usage, thinking, report };
  await store.saveReport(saved);
  return saved;
}

const effortQuery = {
  type: "object",
  properties: {
    refresh: { type: "boolean", default: false },
    effort: { type: "string", enum: [...EFFORTS], default: "medium" },
  },
} as const;

export const readinessRoutes: FastifyPluginAsync = async (app) => {
  // Handy for checking what Claude will actually see.
  app.get("/days", loadRows);

  // Returns today's saved report if there is one. ?refresh=true forces a new Claude call.
  app.get<{ Querystring: { refresh: boolean; effort: Effort } }>(
    "/readiness",
    { schema: { querystring: effortQuery } },
    async (request) => {
      const rows = await loadRows();
      const date = rows.at(-1)?.date;

      if (date && !request.query.refresh) {
        const saved = await store.getReport(date);
        if (saved) return { ...saved, cached: true };
      }

      const result = await generateReadiness(rows, request.query.effort);
      app.log.info({ usage: result.usage, effort: result.effort, ms: result.duration_ms }, "readiness generated");
      return { ...(await saveResult(date!, result)), cached: false };
    },
  );

  // Same report, streamed with Server-Sent Events (SSE) so the browser sees progress.
  // Events: "thinking" (text delta), "partial" (report JSON so far), "done" (saved report), "error".
  app.get<{ Querystring: { effort: Effort } }>(
    "/readiness/stream",
    { schema: { querystring: effortQuery } },
    async (request, reply) => {
      const rows = await loadRows();

      // Take over the raw response: SSE is a long-lived text/event-stream, not a single JSON reply.
      reply.hijack();
      reply.raw.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      const send = (event: string, data: unknown) => reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      // If the browser goes away (tab closed, new request), stop paying for tokens.
      const abort = new AbortController();
      reply.raw.on("close", () => abort.abort());

      try {
        const result = await streamReadiness(
          rows,
          request.query.effort,
          { onThinking: (delta) => send("thinking", delta), onPartial: (partial) => send("partial", partial) },
          abort.signal,
        );
        app.log.info({ usage: result.usage, effort: result.effort, ms: result.duration_ms }, "readiness streamed");
        send("done", { ...(await saveResult(rows.at(-1)!.date, result)), cached: false });
      } catch (err) {
        if (abort.signal.aborted) return;
        request.log.error(err);
        const message =
          err instanceof CoachError ? err.message
          : err instanceof Anthropic.RateLimitError ? "Claude rate limit, retry shortly"
          : err instanceof Anthropic.APIError ? `Claude API error ${err.status}`
          : "Internal error";
        send("error", { error: message });
      } finally {
        reply.raw.end();
      }
    },
  );

  app.get("/reports", async () => store.listReportDates());

  app.get<{ Params: { date: string } }>("/reports/:date", async (request, reply) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(request.params.date)) return reply.code(400).send({ error: "Use YYYY-MM-DD" });
    const saved = await store.getReport(request.params.date);
    return saved ?? reply.code(404).send({ error: "No report for that date" });
  });
};
