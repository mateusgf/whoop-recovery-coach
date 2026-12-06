// Minimal JSON-file persistence. Good enough for a single user (you);
// swap for Postgres/SQLite when the app goes multi-user.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { WhoopCycle, WhoopRecovery, WhoopSleep, WhoopWorkout } from "./whoop/types.js";

const DATA_DIR = "./data";

export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_at: number; // epoch ms
}

export interface WhoopSnapshot {
  synced_at: string;
  recovery: WhoopRecovery[];
  sleep: WhoopSleep[];
  cycles: WhoopCycle[];
  workouts: WhoopWorkout[];
}

async function readJson<T>(name: string): Promise<T | null> {
  try {
    return JSON.parse(await readFile(`${DATA_DIR}/${name}`, "utf8")) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

async function writeJson(name: string, value: unknown): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(`${DATA_DIR}/${name}`, JSON.stringify(value, null, 2));
}

export const store = {
  getTokens: () => readJson<Tokens>("tokens.json"),
  saveTokens: (t: Tokens) => writeJson("tokens.json", t),
  getSnapshot: () => readJson<WhoopSnapshot>("whoop.json"),
  saveSnapshot: (s: WhoopSnapshot) => writeJson("whoop.json", s),
};
