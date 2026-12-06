"use client";

import { Box, Card, Grid, Stack, Text } from "@fragments-sdk/ui";
import { ChartContainer, ChartTooltip } from "@fragments-sdk/ui/chart";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceArea, XAxis, YAxis } from "recharts";
import type { DayRow } from "@/lib/types";

const fmtDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

// Whoop's own recovery zones. Each bar's color is backed by the zone name in the
// tooltip and the legend, so color is never the only signal.
const zone = (v: number) =>
  v >= 67
    ? { name: "Green", color: "var(--fui-color-success)" }
    : v >= 34
      ? { name: "Yellow", color: "var(--fui-color-warning)" }
      : { name: "Red", color: "var(--fui-color-danger)" };

function meanSd(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / (values.length || 1);
  const sd = Math.sqrt(values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length || 1));
  return { mean, sd };
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <Stack direction="row" gap="xs" align="center">
      <Box
        as="span"
        rounded="full"
        display="inline-block"
        width={10}
        height={10}
        style={{ background: color }}
      />
      <Text size="xs" color="secondary">
        {label}
      </Text>
    </Stack>
  );
}

export function TrendCharts({ days }: { days: DayRow[] }) {
  const rows = days.slice(-30).map((d) => ({ ...d, label: fmtDate(d.date) }));
  const hrvHistory = rows.slice(0, -1).flatMap((r) => (typeof r.hrv_ms === "number" ? [r.hrv_ms] : []));
  const { mean, sd } = meanSd(hrvHistory);
  const hrvValues = rows.flatMap((r) => (typeof r.hrv_ms === "number" ? [r.hrv_ms] : []));
  // Fit the y-axis to the data; a line chart doesn't need a zero baseline.
  const hrvMin = Math.max(0, Math.floor((Math.min(...hrvValues, mean - sd) - 4) / 10) * 10);
  const hrvMax = Math.ceil((Math.max(...hrvValues, mean + sd) + 4) / 10) * 10;

  return (
    <Grid columns={{ base: 1, md: 2 }} gap="md">
      <Card>
        <Card.Header>
          <Card.Title>HRV (rMSSD, ms)</Card.Title>
          <Card.Description>
            Shaded band = your baseline {mean.toFixed(1)} ± {sd.toFixed(1)} ms
          </Card.Description>
        </Card.Header>
        <Card.Body>
          <Box height={220}>
            <ChartContainer
              config={{ hrv_ms: { label: "HRV", color: "var(--fui-color-accent)" } }}
              summary={`HRV over the last ${rows.length} days. Baseline ${mean.toFixed(1)} ms.`}
            >
              <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis domain={[hrvMin, hrvMax]} tickLine={false} axisLine={false} />
                <ReferenceArea y1={mean - sd} y2={mean + sd} fill="var(--fui-color-accent)" fillOpacity={0.1} />
                <ChartTooltip valueFormatter={(v) => `${v} ms`} />
                <Line
                  type="linear" // straight segments: smoothing would invent values between days
                  dataKey="hrv_ms"
                  stroke="var(--fui-color-accent)"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 5 }}
                  connectNulls={false}
                />
              </LineChart>
            </ChartContainer>
          </Box>
        </Card.Body>
      </Card>

      <Card>
        <Card.Header>
          <Card.Title>Whoop recovery (%)</Card.Title>
          <Stack direction="row" gap="md" wrap>
            <LegendDot color="var(--fui-color-success)" label="Green 67–100" />
            <LegendDot color="var(--fui-color-warning)" label="Yellow 34–66" />
            <LegendDot color="var(--fui-color-danger)" label="Red 0–33" />
          </Stack>
        </Card.Header>
        <Card.Body>
          <Box height={220}>
            <ChartContainer
              config={{ recovery: { label: "Recovery", color: "var(--fui-color-accent)" } }}
              summary={`Whoop recovery score over the last ${rows.length} days.`}
            >
              <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -16 }} barCategoryGap={2}>
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={24} />
                <YAxis domain={[0, 100]} tickLine={false} axisLine={false} />
                <ChartTooltip
                  valueFormatter={(v) => (typeof v === "number" ? `${v}% · ${zone(v).name}` : String(v))}
                />
                <Bar dataKey="recovery" radius={[4, 4, 0, 0]}>
                  {rows.map((r) => (
                    <Cell key={r.date} fill={typeof r.recovery === "number" ? zone(r.recovery).color : "transparent"} />
                  ))}
                </Bar>
              </BarChart>
            </ChartContainer>
          </Box>
        </Card.Body>
      </Card>
    </Grid>
  );
}
