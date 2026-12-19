import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { snapshot } from "../test/fixtures.js";
import { baselineStats, buildDailyRows } from "./metrics.js";

describe("buildDailyRows", () => {
  const rows = buildDailyRows(snapshot());

  test("returns one row per scored day, oldest first", () => {
    assert.deepEqual(rows.map((r) => r.date), ["2026-03-01", "2026-03-02", "2026-03-03"]);
  });

  test("joins sleep, recovery, strain and workouts for a day, rounding as the coach sees it", () => {
    assert.deepEqual(rows[0], {
      date: "2026-03-01",
      sleep_hours: 7.5, // light + deep + REM; awake time is not sleep
      sleep_performance_pct: 85,
      deep_sleep_hours: 1.5,
      rem_hours: 2,
      respiratory_rate: 14.6,
      recovery: 60,
      hrv_ms: 40,
      rhr_bpm: 55,
      day_strain: 10,
      workouts: ["Running · strain 12.4 · 45min"],
    });
  });

  test("ignores naps, so they don't overwrite the night's sleep", () => {
    assert.equal(rows[1].sleep_hours, 6);
  });

  test("skips records Whoop hasn't scored yet", () => {
    assert.equal(rows.find((r) => r.date === "2026-03-04"), undefined);
  });

  test("returns no rows for an empty snapshot", () => {
    assert.deepEqual(buildDailyRows({ synced_at: "", sleep: [], recovery: [], cycles: [], workouts: [] }), []);
  });
});

describe("baselineStats", () => {
  test("gives mean, population SD and count per metric", () => {
    const stats = baselineStats(buildDailyRows(snapshot()));
    // recovery 60, 40, 80 → mean 60, SD √(800/3) ≈ 16.3
    assert.deepEqual(stats.recovery, { mean: 60, sd: 16.3, n: 3 });
    assert.deepEqual(stats.rhr_bpm, { mean: 55, sd: 4.1, n: 3 });
  });

  test("only counts days that have the metric", () => {
    const stats = baselineStats([{ date: "2026-03-01", recovery: 50, workouts: [] }, { date: "2026-03-02", workouts: [] }]);
    assert.deepEqual(stats.recovery, { mean: 50, sd: 0, n: 1 });
  });

  test("returns null for a metric with no values", () => {
    assert.equal(baselineStats([]).hrv_ms, null);
  });
});
