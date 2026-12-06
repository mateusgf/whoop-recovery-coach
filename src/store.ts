// Minimal JSON-file persistence. Good enough for a single user (you);
// swap for Postgres/SQLite when the app goes multi-user.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type Anthropic from "@anthropic-ai/sdk";
import type { ReadinessReport } from "./coach/readiness.js";
import type { WhoopCycle, WhoopRecovery, WhoopSleep, WhoopWorkout } from "./whoop/types.js";

const DATA_DIR = fileURLToPath(new URL("../data", import.meta.url));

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
  const path = `${DATA_DIR}/${name}`;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(value, null, 2));
}

// One saved report per day, so reloading the dashboard doesn't re-call Claude.
export interface SavedReport {
  date: string; // YYYY-MM-DD the report is for
  generated_at: string;
  model: string;
  effort: string;
  duration_ms: number;
  usage: unknown;
  thinking: string; // summarized thinking, empty if Claude chose not to think
  report: ReadinessReport;
}

// A coach conversation. `messages` is the exact API history (incl. thinking and tool blocks),
// replayed as-is on the next turn.
export interface Chat {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: Anthropic.Beta.BetaMessageParam[];
}

export const store = {
  getTokens: () => readJson<Tokens>("tokens.json"),
  saveTokens: (t: Tokens) => writeJson("tokens.json", t),
  getSnapshot: () => readJson<WhoopSnapshot>("whoop.json"),
  saveSnapshot: (s: WhoopSnapshot) => writeJson("whoop.json", s),
  getReport: (date: string) => readJson<SavedReport>(`reports/${date}.json`),
  saveReport: (r: SavedReport) => writeJson(`reports/${r.date}.json`, r),
  getChat: (id: string) => readJson<Chat>(`chats/${id}.json`),
  saveChat: (c: Chat) => writeJson(`chats/${c.id}.json`, c),
  async listChats(): Promise<Omit<Chat, "messages">[]> {
    let files: string[] = [];
    try {
      files = (await readdir(`${DATA_DIR}/chats`)).filter((f) => f.endsWith(".json"));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    const chats = await Promise.all(files.map((f) => readJson<Chat>(`chats/${f}`)));
    return chats
      .filter((c): c is Chat => c !== null)
      .map(({ messages: _messages, ...meta }) => meta)
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  },
  async listReportDates(): Promise<string[]> {
    try {
      const files = await readdir(`${DATA_DIR}/reports`);
      return files.filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
  },
};
