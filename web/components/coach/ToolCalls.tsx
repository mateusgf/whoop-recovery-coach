"use client";

import { Collapsible, List, Loading, Stack, Text } from "@fragments-sdk/ui";
import type { ToolCallView } from "@/lib/chat";

type Input = Record<string, string | number | undefined>;

// Human-readable labels for the backend's tools (src/coach/tools.ts).
function label(tool: ToolCallView): string {
  const i = (tool.input ?? {}) as Input;
  switch (tool.name) {
    case "get_data_overview": return "Checked which data is available";
    case "get_daily_metrics": return `Daily metrics ${i.start_date} → ${i.end_date}`;
    case "get_sleep_details": return `Sleep details for ${i.date}`;
    case "get_workouts": return `Workouts ${i.start_date} → ${i.end_date}`;
    case "compare_to_baseline": return `Compared ${i.date} to ${i.baseline_days}-day baseline`;
    case "get_readiness_report": return `Readiness report for ${i.date}`;
    case "memory": return memoryLabel(i);
    default: return tool.name;
  }
}

// The memory tool's input is a file command (src/coach/memory.ts).
function memoryLabel(i: Input): string {
  switch (i.command) {
    case "view": return `Checked memory ${i.path}`;
    case "create": return `Remembered ${i.path}`;
    case "str_replace":
    case "insert": return `Updated memory ${i.path}`;
    case "delete": return `Forgot ${i.path}`;
    case "rename": return `Renamed memory ${i.old_path} → ${i.new_path}`;
    default: return "Memory";
  }
}

/** The tool calls Claude made while answering: shows the agent "looking at the data". */
export function ToolCalls({ tools, live = false }: { tools: ToolCallView[]; live?: boolean }) {
  if (tools.length === 0) return null;
  // Summaries only exist in the live stream (they aren't part of the saved API history),
  // so outside a live turn every call is finished.
  const isDone = (t: ToolCallView) => !live || Boolean(t.summary);
  const running = tools.filter((t) => !isDone(t)).length;
  const title = running
    ? `Looking at your data… (${tools.length - running}/${tools.length})`
    : `Looked at your data · ${tools.length} tool call${tools.length === 1 ? "" : "s"}`;

  return (
    <Collapsible defaultOpen={live}>
      <Collapsible.Trigger>
        <Text size="xs" color="tertiary">
          {title}
        </Text>
      </Collapsible.Trigger>
      <Collapsible.Content>
        <List variant="none" gap="xs">
          {tools.map((t) => (
            <List.Item key={t.id}>
              <Stack direction="row" gap="sm" align="center">
                {isDone(t) ? <Text size="xs" color="tertiary">✓</Text> : <Loading size="sm" label="Running" />}
                <Text size="xs" color="secondary">
                  {label(t)}
                </Text>
                {t.summary && (
                  <Text size="xs" color="tertiary">
                    · {t.summary}
                  </Text>
                )}
              </Stack>
            </List.Item>
          ))}
        </List>
      </Collapsible.Content>
    </Collapsible>
  );
}
