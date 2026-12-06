import type { FastifyPluginAsync } from "fastify";
import { buildDailyRows } from "../coach/metrics.js";
import { generateReadiness } from "../coach/readiness.js";
import { store } from "../store.js";

export const readinessRoutes: FastifyPluginAsync = async (app) => {
  // Handy for checking what Claude will actually see.
  app.get("/days", async () => {
    const snapshot = await store.getSnapshot();
    return snapshot ? buildDailyRows(snapshot) : [];
  });

  app.get("/readiness", async () => {
    const snapshot = await store.getSnapshot();
    const rows = snapshot ? buildDailyRows(snapshot) : [];
    const { report, usage } = await generateReadiness(rows);
    app.log.info({ usage }, "readiness generated");
    return { date: rows[rows.length - 1].date, ...report };
  });
};
