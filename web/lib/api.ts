import type { DayRow, SavedReport } from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? body.message ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  days: () => request<DayRow[]>("/days"),
  readiness: () => request<SavedReport>("/readiness"),
  reportDates: () => request<string[]>("/reports"),
  report: (date: string) => request<SavedReport>(`/reports/${date}`),
  sync: (days = 30) =>
    request<{ synced_at: string; counts: Record<string, number> }>(`/sync?days=${days}`, { method: "POST" }),
};
