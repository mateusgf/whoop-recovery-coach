import Anthropic from "@anthropic-ai/sdk";
import Fastify from "fastify";
import { CoachError } from "./coach/readiness.js";
import { config } from "./config.js";
import { authRoutes } from "./routes/auth.js";
import { chatRoutes } from "./routes/chat.js";
import { readinessRoutes } from "./routes/readiness.js";
import { syncRoutes } from "./routes/sync.js";

const app = Fastify({ logger: true });

// Map known failures to useful HTTP responses. Most specific first.
// Must be set before registering routes: plugins inherit the handler at registration time.
app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  if (error instanceof CoachError) return reply.code(422).send({ error: error.message });
  if (error instanceof Anthropic.RateLimitError) return reply.code(429).send({ error: "Claude rate limit, retry shortly" });
  if (error instanceof Anthropic.AuthenticationError) return reply.code(500).send({ error: "Invalid ANTHROPIC_API_KEY" });
  if (error instanceof Anthropic.APIError) return reply.code(502).send({ error: `Claude API error ${error.status}` });
  return reply.code(500).send({ error: error instanceof Error ? error.message : "Internal error" });
});

app.get("/health", async () => ({ status: "ok" }));
await app.register(authRoutes);
await app.register(syncRoutes);
await app.register(readinessRoutes);
await app.register(chatRoutes);

await app.listen({ port: config.PORT });
