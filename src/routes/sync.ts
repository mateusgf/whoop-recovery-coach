import type { FastifyPluginAsync } from "fastify";
import { store } from "../store.js";
import { whoop } from "../whoop/client.js";

export const syncRoutes: FastifyPluginAsync = async (app) => {
  app.post<{ Querystring: { days?: number } }>(
    "/sync",
    {
      schema: {
        querystring: {
          type: "object",
          properties: { days: { type: "integer", minimum: 1, maximum: 90, default: 30 } },
        },
      },
    },
    async (request) => {
      const days = request.query.days ?? 30;
      const end = new Date();
      const start = new Date(end.getTime() - days * 86_400_000);

      const [recovery, sleep, cycles, workouts] = await Promise.all([
        whoop.recovery(start, end),
        whoop.sleep(start, end),
        whoop.cycles(start, end),
        whoop.workouts(start, end),
      ]);

      await store.saveSnapshot({ synced_at: end.toISOString(), recovery, sleep, cycles, workouts });

      return {
        synced_at: end.toISOString(),
        counts: { recovery: recovery.length, sleep: sleep.length, cycles: cycles.length, workouts: workouts.length },
      };
    },
  );
};
