// Invented Whoop data for unit tests. Never copy real records from data/ here: the repo is public.
//
// Three days in Spain (winter time, UTC+01:00):
//   2026-03-01  recovery 60, HRV 40, RHR 55, 7.5h sleep, a 45-min run
//   2026-03-02  recovery 40, HRV 30, RHR 60, 6h sleep, plus a nap
//   2026-03-03  recovery 80, HRV 50, RHR 50, 8h sleep
// Plus records Whoop hasn't scored yet, which must be ignored.
import type { WhoopSnapshot } from "../store.js";
import type { WhoopCycle, WhoopRecovery, WhoopSleep, WhoopWorkout } from "../whoop/types.js";

const H = 3_600_000; // one hour in ms

function sleep(o: { id: string; cycle_id: number; start: string; end: string; light: number; deep: number; rem: number; nap?: boolean }): WhoopSleep {
  return {
    id: o.id,
    cycle_id: o.cycle_id,
    start: o.start,
    end: o.end,
    timezone_offset: "+01:00",
    nap: o.nap ?? false,
    score_state: "SCORED",
    score: {
      stage_summary: {
        total_in_bed_time_milli: (o.light + o.deep + o.rem + 0.5) * H,
        total_awake_time_milli: 0.5 * H,
        total_light_sleep_time_milli: o.light * H,
        total_slow_wave_sleep_time_milli: o.deep * H,
        total_rem_sleep_time_milli: o.rem * H,
        sleep_cycle_count: 4,
        disturbance_count: 3,
      },
      sleep_needed: {
        baseline_milli: 8 * H,
        need_from_sleep_debt_milli: 0.5 * H,
        need_from_recent_strain_milli: 0.25 * H,
        need_from_recent_nap_milli: 0,
      },
      respiratory_rate: 14.56,
      sleep_performance_percentage: 85,
      sleep_consistency_percentage: 70,
      sleep_efficiency_percentage: 92.34,
    },
  };
}

function recovery(cycle_id: number, created_at: string, recovery_score: number, hrv: number, rhr: number): WhoopRecovery {
  return {
    cycle_id,
    sleep_id: `sleep-${cycle_id}`,
    created_at,
    score_state: "SCORED",
    score: { user_calibrating: false, recovery_score, resting_heart_rate: rhr, hrv_rmssd_milli: hrv },
  };
}

function cycle(id: number, start: string, strain: number): WhoopCycle {
  return { id, start, score_state: "SCORED", score: { strain, kilojoule: 8000, average_heart_rate: 70, max_heart_rate: 150 } };
}

export function snapshot(): WhoopSnapshot {
  const run: WhoopWorkout = {
    id: "workout-1",
    start: "2026-03-01T17:00:00.000Z", // 18:00 in Spain
    end: "2026-03-01T17:45:00.000Z",
    timezone_offset: "+01:00",
    sport_name: "Running",
    score_state: "SCORED",
    score: {
      strain: 12.36,
      average_heart_rate: 150,
      max_heart_rate: 178,
      kilojoule: 2100.4,
      distance_meter: 8040,
      zone_durations: { zone_two_milli: 10 * 60_000, zone_three_milli: 35 * 60_000 },
    },
  };

  return {
    synced_at: "2026-03-03T09:00:00.000Z",
    sleep: [
      sleep({ id: "s1", cycle_id: 1, start: "2026-02-28T23:00:00.000Z", end: "2026-03-01T07:00:00.000Z", light: 4, deep: 1.5, rem: 2 }),
      sleep({ id: "s2", cycle_id: 2, start: "2026-03-01T22:30:00.000Z", end: "2026-03-02T05:30:00.000Z", light: 3.5, deep: 1, rem: 1.5 }),
      sleep({ id: "nap", cycle_id: 2, start: "2026-03-02T14:00:00.000Z", end: "2026-03-02T14:30:00.000Z", light: 0.5, deep: 0, rem: 0, nap: true }),
      sleep({ id: "s3", cycle_id: 3, start: "2026-03-02T22:00:00.000Z", end: "2026-03-03T07:00:00.000Z", light: 4.5, deep: 1.5, rem: 2 }),
      { ...sleep({ id: "pending", cycle_id: 4, start: "2026-03-03T22:00:00.000Z", end: "2026-03-04T06:00:00.000Z", light: 4, deep: 1, rem: 2 }), score_state: "PENDING_SCORE", score: undefined },
    ],
    recovery: [
      recovery(1, "2026-03-01T07:05:00.000Z", 60, 40.04, 55),
      recovery(2, "2026-03-02T05:35:00.000Z", 40, 30, 60),
      recovery(3, "2026-03-03T07:05:00.000Z", 80, 50, 50),
      { cycle_id: 4, sleep_id: "pending", created_at: "2026-03-04T06:05:00.000Z", score_state: "PENDING_SCORE" },
    ],
    cycles: [
      cycle(1, "2026-03-01T00:00:00.000Z", 10.04),
      cycle(2, "2026-03-02T00:00:00.000Z", 6),
      cycle(3, "2026-03-03T00:00:00.000Z", 14.26),
    ],
    workouts: [run],
  };
}
