// Runs each tool the way the chat and the MCP server do: validate the input with the tool's
// Zod schema, then call run() with the data. The data is passed in, so no files are read.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { snapshot } from "../test/fixtures.js";
import { buildDailyRows } from "./metrics.js";
import { coachTools, localDate, type CoachData } from "./tools.js";

const data: CoachData = { snapshot: snapshot(), rows: buildDailyRows(snapshot()) };
const empty: CoachData = { snapshot: null, rows: [] };

function getTool(name: string) {
  const tool = coachTools.find((t) => t.name === name);
  assert.ok(tool, `no tool named ${name}`);
  return tool;
}

async function call(name: string, input: unknown, d = data) {
  const tool = getTool(name);
  return tool.run(tool.inputSchema.parse(input), d);
}

// Typed access to a tool result in assertions.
const result = (r: { result: unknown }) => r.result as Record<string, any>;

describe("input schemas", () => {
  test("accept YYYY-MM-DD dates", () => {
    assert.ok(getTool("get_daily_metrics").inputSchema.safeParse({ start_date: "2026-03-01", end_date: "2026-03-03" }).success);
  });

  test("reject other date formats, so Claude gets an error instead of empty data", () => {
    for (const bad of ["2026/03/01", "01-03-2026", "March 1", ""]) {
      assert.equal(getTool("get_sleep_details").inputSchema.safeParse({ date: bad }).success, false, bad);
    }
  });

  test("require whole numbers for baseline_days", () => {
    assert.equal(getTool("compare_to_baseline").inputSchema.safeParse({ date: "2026-03-03", baseline_days: 2.5 }).success, false);
  });
});

describe("get_data_overview", () => {
  test("reports the synced date range", async () => {
    const r = result(await call("get_data_overview", {}));
    assert.equal(r.first_date, "2026-03-01");
    assert.equal(r.last_date, "2026-03-03");
    assert.equal(r.days_with_data, 3);
  });

  test("works before the first sync", async () => {
    const r = result(await call("get_data_overview", {}, empty));
    assert.equal(r.days_with_data, 0);
    assert.equal(r.first_date, null);
  });
});

describe("get_daily_metrics", () => {
  test("includes both ends of the range", async () => {
    const r = await call("get_daily_metrics", { start_date: "2026-03-02", end_date: "2026-03-03" });
    assert.deepEqual((r.result as { date: string }[]).map((d) => d.date), ["2026-03-02", "2026-03-03"]);
    assert.equal(r.summary, "2 days");
  });
});

describe("get_sleep_details", () => {
  test("converts bed and wake times to the sleep's own time zone", async () => {
    const r = result(await call("get_sleep_details", { date: "2026-03-02" }));
    assert.equal(r.bedtime_local, "23:30"); // 22:30Z at +01:00
    assert.equal(r.wake_local, "06:30");
    assert.equal(r.efficiency_pct, 92.3);
  });

  test("lists the day's naps separately", async () => {
    const r = result(await call("get_sleep_details", { date: "2026-03-02" }));
    assert.deepEqual(r.naps, [{ start_local: "15:00", hours: 1 }]);
  });

  test("says when there is no scored sleep", async () => {
    assert.deepEqual((await call("get_sleep_details", { date: "2026-03-04" })).result, { date: "2026-03-04", found: false });
  });
});

describe("get_workouts", () => {
  test("returns workouts in the range with distance and zone minutes", async () => {
    const [run] = result(await call("get_workouts", { start_date: "2026-03-01", end_date: "2026-03-01" })) as any[];
    assert.equal(run.sport, "Running");
    assert.equal(run.start_local, "18:00");
    assert.equal(run.minutes, 45);
    assert.equal(run.distance_km, 8);
    assert.deepEqual(run.zone_minutes, { zone_two: 10, zone_three: 35 });
  });

  test("returns nothing outside the range", async () => {
    assert.deepEqual((await call("get_workouts", { start_date: "2026-03-02", end_date: "2026-03-03" })).result, []);
  });
});

describe("compare_to_baseline", () => {
  test("uses only the days before the date and returns z-scores", async () => {
    const r = result(await call("compare_to_baseline", { date: "2026-03-03", baseline_days: 30 }));
    // Baseline is 1 and 2 March: recovery 60 and 40 → mean 50, SD 10. 3 March is 80 → z = 3.
    assert.equal(r.baseline_days, 2);
    assert.deepEqual(r.metrics.recovery, { value: 80, baseline_mean: 50, baseline_sd: 10, z: 3 });
    assert.equal(r.metrics.rhr_bpm.z, -3); // 50 vs 57.5 ± 2.5
  });

  test("gives z = null when the baseline has no spread", async () => {
    const r = result(await call("compare_to_baseline", { date: "2026-03-02", baseline_days: 30 }));
    assert.equal(r.metrics.recovery.baseline_sd, 0); // a single baseline day
    assert.equal(r.metrics.recovery.z, null);
  });

  test("says when the date has no data", async () => {
    assert.deepEqual((await call("compare_to_baseline", { date: "2026-04-01", baseline_days: 30 })).result, {
      date: "2026-04-01",
      found: false,
    });
  });
});

describe("localDate", () => {
  // Pin the time zone so the test gives the same answer on any machine.
  process.env.TZ = "Europe/Madrid";

  test("after midnight in Spain, it's already the next day (UTC is still on the previous one)", () => {
    assert.equal(localDate(new Date("2026-12-16T23:30:00Z")), "2026-12-17"); // 00:30 CET
    assert.equal(localDate(new Date("2026-07-16T22:30:00Z")), "2026-07-17"); // 00:30 CEST (summer)
  });

  test("late evening is still the same day", () => {
    assert.equal(localDate(new Date("2026-12-17T22:59:00Z")), "2026-12-17"); // 23:59 CET
  });
});
