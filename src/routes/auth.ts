import { randomBytes } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import { config } from "../config.js";
import { buildAuthorizeUrl, exchangeCode } from "../whoop/oauth.js";

// In-memory CSRF state. Fine for a single local user; use a session store later.
const pendingStates = new Set<string>();

/** Sends the browser back to the dashboard, which shows the outcome as an alert. */
function backToDashboard(params: Record<string, string>): string {
  const url = new URL(config.WEB_URL);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  app.get("/auth/whoop", async (_request, reply) => {
    const state = randomBytes(16).toString("hex");
    pendingStates.add(state);
    return reply.redirect(buildAuthorizeUrl(state));
  });

  app.get<{ Querystring: { code?: string; state?: string; error?: string; error_description?: string } }>(
    "/auth/whoop/callback",
    async (request, reply) => {
      const { code, state, error, error_description } = request.query;
      if (error) {
        // e.g. the user pressed "Deny" on Whoop's consent screen
        return reply.redirect(backToDashboard({ whoop_error: error_description ?? error }));
      }
      if (!code || !state || !pendingStates.delete(state)) {
        return reply.redirect(backToDashboard({ whoop_error: "Sign-in link expired, please try again" }));
      }
      try {
        await exchangeCode(code);
      } catch (err) {
        request.log.error(err);
        return reply.redirect(backToDashboard({ whoop_error: "Could not finish connecting to Whoop" }));
      }
      return reply.redirect(backToDashboard({ whoop: "connected" }));
    },
  );
};
