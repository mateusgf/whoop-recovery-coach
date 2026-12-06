import { getAccessToken } from "./oauth.js";
import type { WhoopCycle, WhoopPage, WhoopRecovery, WhoopSleep, WhoopWorkout } from "./types.js";

const BASE_URL = "https://api.prod.whoop.com/developer";

/** Fetches every record in [start, end) by following `next_token` pages (max 25 per page). */
async function fetchAll<T>(path: string, start: Date, end: Date): Promise<T[]> {
  const records: T[] = [];
  let nextToken: string | null | undefined;

  do {
    const url = new URL(`${BASE_URL}${path}`);
    url.searchParams.set("limit", "25");
    url.searchParams.set("start", start.toISOString());
    url.searchParams.set("end", end.toISOString());
    if (nextToken) url.searchParams.set("nextToken", nextToken);

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${await getAccessToken()}` },
    });
    if (!res.ok) {
      throw new Error(`Whoop GET ${path} failed: ${res.status} ${await res.text()}`);
    }
    const page = (await res.json()) as WhoopPage<T>;
    records.push(...page.records);
    nextToken = page.next_token;
  } while (nextToken);

  return records;
}

export const whoop = {
  recovery: (start: Date, end: Date) => fetchAll<WhoopRecovery>("/v2/recovery", start, end),
  sleep: (start: Date, end: Date) => fetchAll<WhoopSleep>("/v2/activity/sleep", start, end),
  cycles: (start: Date, end: Date) => fetchAll<WhoopCycle>("/v2/cycle", start, end),
  workouts: (start: Date, end: Date) => fetchAll<WhoopWorkout>("/v2/activity/workout", start, end),
};
