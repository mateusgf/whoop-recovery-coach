// Mirrors the backend types (src/coach/readiness.ts, src/coach/metrics.ts, src/store.ts).
// Kept as a copy so the web app has no build-time dependency on the backend.

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export type Impact = "positive" | "neutral" | "negative";
export type Verdict = "push" | "maintain" | "recover";

export interface ReadinessReport {
  readiness_score: number;
  verdict: Verdict;
  headline: string;
  key_factors: { metric: string; observation: string; impact: Impact }[];
  training_suggestion: string;
  recovery_tips: string[];
  caveats: string[];
}

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  output_tokens_details?: { thinking_tokens?: number } | null;
}

export interface SavedReport {
  date: string;
  generated_at: string;
  model: string;
  effort: Effort;
  duration_ms: number;
  usage: Usage;
  thinking: string;
  report: ReadinessReport;
  cached?: boolean;
}

export interface DayRow {
  date: string;
  recovery?: number;
  hrv_ms?: number;
  rhr_bpm?: number;
  sleep_hours?: number;
  sleep_performance_pct?: number;
  deep_sleep_hours?: number;
  rem_hours?: number;
  respiratory_rate?: number;
  day_strain?: number;
  workouts: string[];
}

/** While streaming, any field may still be missing (or a string may be cut mid-word). */
export type PartialReport = Partial<Omit<ReadinessReport, "key_factors">> & {
  key_factors?: Partial<ReadinessReport["key_factors"][number]>[];
};
