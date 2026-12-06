// Turns raw Whoop records into one compact row per day, plus baseline stats.
// Arithmetic happens here in code. Claude interprets the numbers; it doesn't calculate them.
import type { WhoopSnapshot } from "../store.js";

export interface DayRow {
  date: string; // YYYY-MM-DD (day the sleep ended)
  recovery?: number;
  hrv_ms?: number;
  rhr_bpm?: number;
  sleep_hours?: number;
  sleep_performance_pct?: number;
  deep_sleep_hours?: number;
  rem_hours?: number;
  respiratory_rate?: number;
  day_strain?: number;
  workouts: string[]; // e.g. "Running · strain 12.4 · 48min"
}

const hours = (ms: number) => Math.round((ms / 3_600_000) * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

export function buildDailyRows(s: WhoopSnapshot): DayRow[] {
  const byCycle = new Map<number, DayRow>();
  const rowFor = (cycleId: number, date: string) => {
    let row = byCycle.get(cycleId);
    if (!row) {
      row = { date, workouts: [] };
      byCycle.set(cycleId, row);
    }
    return row;
  };

  // Main sleeps (not naps) anchor each day.
  for (const sl of s.sleep) {
    if (sl.nap || !sl.score) continue;
    const st = sl.score.stage_summary;
    const asleep = st.total_light_sleep_time_milli + st.total_slow_wave_sleep_time_milli + st.total_rem_sleep_time_milli;
    Object.assign(rowFor(sl.cycle_id, sl.end.slice(0, 10)), {
      sleep_hours: hours(asleep),
      sleep_performance_pct: sl.score.sleep_performance_percentage,
      deep_sleep_hours: hours(st.total_slow_wave_sleep_time_milli),
      rem_hours: hours(st.total_rem_sleep_time_milli),
      respiratory_rate: sl.score.respiratory_rate && round1(sl.score.respiratory_rate),
    });
  }

  for (const r of s.recovery) {
    if (!r.score) continue;
    Object.assign(rowFor(r.cycle_id, r.created_at.slice(0, 10)), {
      recovery: r.score.recovery_score,
      hrv_ms: round1(r.score.hrv_rmssd_milli),
      rhr_bpm: r.score.resting_heart_rate,
    });
  }

  for (const c of s.cycles) {
    if (!c.score) continue;
    rowFor(c.id, c.start.slice(0, 10)).day_strain = round1(c.score.strain);
  }

  const rows = [...byCycle.values()].sort((a, b) => a.date.localeCompare(b.date));

  // Attach workouts to the row whose date matches the workout's start date.
  for (const w of s.workouts) {
    if (!w.score) continue;
    const row = rows.find((r) => r.date === w.start.slice(0, 10));
    const mins = Math.round((Date.parse(w.end) - Date.parse(w.start)) / 60_000);
    row?.workouts.push(`${w.sport_name ?? "Activity"} · strain ${round1(w.score.strain)} · ${mins}min`);
  }

  return rows;
}

type NumericKey = { [K in keyof DayRow]-?: DayRow[K] extends number | undefined ? K : never }[keyof DayRow];

export function baselineStats(rows: DayRow[]) {
  const stat = (key: NumericKey) => {
    const values = rows.map((r) => r[key]).filter((v): v is number => typeof v === "number");
    if (values.length === 0) return null;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / values.length);
    return { mean: round1(mean), sd: round1(sd), n: values.length };
  };
  return {
    recovery: stat("recovery"),
    hrv_ms: stat("hrv_ms"),
    rhr_bpm: stat("rhr_bpm"),
    sleep_hours: stat("sleep_hours"),
    deep_sleep_hours: stat("deep_sleep_hours"),
    rem_hours: stat("rem_hours"),
    day_strain: stat("day_strain"),
  };
}
