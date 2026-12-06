import { randomBytes } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { buildAuthorizeUrl, exchangeCode } from "../whoop/oauth.js";

// In-memory CSRF state. Fine for a single local user; use a session store later.
const pendingStates = new Set<string>();

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.get("/auth/whoop", async (_request, reply) => {
    const state = randomBytes(16).toString("hex");
    pendingStates.add(state);
    return reply.redirect(buildAuthorizeUrl(state));
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
    "/auth/whoop/callback",
    async (request, reply) => {
      const { code, state, error } = request.query;
      if (error) return reply.code(400).send({ error });
      if (!code || !state || !pendingStates.delete(state)) {
        return reply.code(400).send({ error: "Invalid or expired OAuth state" });
      }
      await exchangeCode(code);
      return { connected: true, next: "POST /sync to pull your data" };
    },
  );
};
