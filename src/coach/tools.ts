// Tools the coach can call to look at the data itself, instead of us pasting everything
// into the prompt. Each tool returns JSON text; numbers are computed here, in code.
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { store, type WhoopSnapshot } from "../store.js";
import { baselineStats, buildDailyRows, type DayRow } from "./metrics.js";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Date as YYYY-MM-DD");
const hours = (ms: number) => Math.round((ms / 3_600_000) * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

/** "2026-09-30T23:41:00.000Z" + "+03:00" → "02:41" local time. */
function localTime(iso: string, offset = "+00:00"): string {
  const sign = offset.startsWith("-") ? -1 : 1;
  const [h, m] = offset.slice(1).split(":").map(Number);
  const local = new Date(Date.parse(iso) + sign * (h * 60 + m) * 60_000);
  return local.toISOString().slice(11, 16);
}

/** Called around every tool execution, so the route can show tool activity in the UI. */
export interface ToolHooks {
  onToolStart: (id: string, name: string, input: unknown) => void;
  onToolEnd: (id: string, name: string, summary: string) => void;
}

const json = (value: unknown) => JSON.stringify(value);

export function makeCoachTools(snapshot: WhoopSnapshot | null, hooks: ToolHooks) {
  const rows: DayRow[] = snapshot ? buildDailyRows(snapshot) : [];
  const inRange = (start: string, end: string) => rows.filter((r) => r.date >= start && r.date <= end);

  // Wraps each tool's run() so the UI sees when it starts and finishes.
  function tool<S extends z.ZodType>(def: {
    name: string;
    description: string;
    inputSchema: S;
    run: (input: z.infer<S>) => Promise<{ result: unknown; summary: string }>;
  }) {
    return betaZodTool({
      name: def.name,
      description: def.description,
      inputSchema: def.inputSchema,
      run: async (input, context) => {
        const id = context?.toolUse.id ?? def.name;
        hooks.onToolStart(id, def.name, input);
        const { result, summary } = await def.run(input);
        hooks.onToolEnd(id, def.name, summary);
        return json(result);
      },
    });
  }

  return [
    tool({
      name: "get_data_overview",
      description:
        "Returns today's date and which dates have synced Whoop data. Call this first when the question involves " +
        "relative dates (\"yesterday\", \"this week\") or when you need to know what data exists.",
      inputSchema: z.object({}),
      run: async () => {
        const result = {
          today: new Date().toISOString().slice(0, 10),
          first_date: rows[0]?.date ?? null,
          last_date: rows.at(-1)?.date ?? null,
          days_with_data: rows.length,
          synced_at: snapshot?.synced_at ?? null,
        };
        return { result, summary: `${rows.length} days, ${result.first_date} → ${result.last_date}` };
      },
    }),

    tool({
      name: "get_daily_metrics",
      description:
        "One row per day: recovery %, HRV (ms), resting HR, sleep hours and performance, deep/REM hours, " +
        "respiratory rate, day strain and workouts. Use for trends and for spotting specific days.",
      inputSchema: z.object({ start_date: isoDate, end_date: isoDate }),
      run: async ({ start_date, end_date }) => {
        const result = inRange(start_date, end_date);
        return { result, summary: `${result.length} days` };
      },
    }),

    tool({
      name: "get_sleep_details",
      description:
        "Full detail for the main sleep that ended on a date: local bedtime and wake time, stage breakdown, " +
        "disturbances, efficiency/consistency, and Whoop's sleep-need breakdown. Also lists naps that day.",
      inputSchema: z.object({ date: isoDate.describe("The date the sleep ended (the morning)") }),
      run: async ({ date }) => {
        const sleeps = (snapshot?.sleep ?? []).filter((s) => s.end.slice(0, 10) === date && s.score);
        const main = sleeps.find((s) => !s.nap);
        if (!main?.score) return { result: { date, found: false }, summary: "no scored sleep" };
        const st = main.score.stage_summary;
        const need = main.score.sleep_needed;
        const result = {
          date,
          found: true,
          bedtime_local: localTime(main.start, main.timezone_offset),
          wake_local: localTime(main.end, main.timezone_offset),
          in_bed_hours: hours(st.total_in_bed_time_milli),
          awake_hours: hours(st.total_awake_time_milli),
          light_hours: hours(st.total_light_sleep_time_milli),
          deep_hours: hours(st.total_slow_wave_sleep_time_milli),
          rem_hours: hours(st.total_rem_sleep_time_milli),
          sleep_cycles: st.sleep_cycle_count,
          disturbances: st.disturbance_count,
          performance_pct: main.score.sleep_performance_percentage,
          efficiency_pct: main.score.sleep_efficiency_percentage && round1(main.score.sleep_efficiency_percentage),
          consistency_pct: main.score.sleep_consistency_percentage,
          respiratory_rate: main.score.respiratory_rate && round1(main.score.respiratory_rate),
          sleep_need_hours: {
            baseline: hours(need.baseline_milli),
            from_sleep_debt: hours(need.need_from_sleep_debt_milli),
            from_recent_strain: hours(need.need_from_recent_strain_milli),
            from_naps: hours(need.need_from_recent_nap_milli),
          },
          naps: sleeps
            .filter((s) => s.nap && s.score)
            .map((s) => ({ start_local: localTime(s.start, s.timezone_offset), hours: hours(s.score!.stage_summary.total_in_bed_time_milli) })),
        };
        return { result, summary: `bed ${result.bedtime_local}, wake ${result.wake_local}` };
      },
    }),

    tool({
      name: "get_workouts",
      description:
        "Workouts in a date range: sport, local start time, duration, strain, average/max heart rate, energy, " +
        "distance and minutes per heart-rate zone (zone_0 lowest … zone_5 highest).",
      inputSchema: z.object({ start_date: isoDate, end_date: isoDate }),
      run: async ({ start_date, end_date }) => {
        const result = (snapshot?.workouts ?? [])
          .filter((w) => w.score && w.start.slice(0, 10) >= start_date && w.start.slice(0, 10) <= end_date)
          .map((w) => ({
            date: w.start.slice(0, 10),
            start_local: localTime(w.start, w.timezone_offset),
            sport: w.sport_name ?? "activity",
            minutes: Math.round((Date.parse(w.end) - Date.parse(w.start)) / 60_000),
            strain: round1(w.score!.strain),
            avg_hr: w.score!.average_heart_rate,
            max_hr: w.score!.max_heart_rate,
            kilojoules: Math.round(w.score!.kilojoule),
            distance_km: w.score!.distance_meter ? round1(w.score!.distance_meter / 1000) : undefined,
            zone_minutes: Object.fromEntries(
              Object.entries(w.score!.zone_durations ?? {}).map(([k, ms]) => [k.replace("_milli", ""), Math.round(ms / 60_000)]),
            ),
          }));
        return { result, summary: `${result.length} workouts` };
      },
    }),

    tool({
      name: "compare_to_baseline",
      description:
        "Compares one day's metrics to the person's own baseline (mean and SD of the N days before it). " +
        "Returns z-scores: |z| > 1 is notable, |z| > 2 is unusual.",
      inputSchema: z.object({
        date: isoDate,
        baseline_days: z.number().int().describe("Days before `date` to use as baseline, e.g. 30"),
      }),
      run: async ({ date, baseline_days }) => {
        const day = rows.find((r) => r.date === date);
        if (!day) return { result: { date, found: false }, summary: "no data for that day" };
        const history = rows.filter((r) => r.date < date).slice(-Math.max(3, baseline_days));
        const base = baselineStats(history);
        const metrics = Object.fromEntries(
          (Object.keys(base) as (keyof typeof base)[]).map((key) => {
            const value = day[key];
            const b = base[key];
            const z = b && typeof value === "number" && b.sd > 0 ? round1((value - b.mean) / b.sd) : null;
            return [key, { value: value ?? null, baseline_mean: b?.mean ?? null, baseline_sd: b?.sd ?? null, z }];
          }),
        );
        return { result: { date, baseline_days: history.length, metrics }, summary: `vs ${history.length}-day baseline` };
      },
    }),

    tool({
      name: "get_readiness_report",
      description: "The saved daily readiness report for a date, if one was generated.",
      inputSchema: z.object({ date: isoDate }),
      run: async ({ date }) => {
        const saved = await store.getReport(date);
        if (!saved) return { result: { date, found: false }, summary: "no report" };
        return { result: { date, ...saved.report }, summary: `score ${saved.report.readiness_score}, ${saved.report.verdict}` };
      },
    }),
  ];
}
