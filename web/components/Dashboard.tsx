"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert, Box, Button, EmptyState, Loading, Select, Stack, Text, ThinkingIndicator } from "@fragments-sdk/ui";
import { api } from "@/lib/api";
import { EFFORTS, type DayRow, type Effort, type SavedReport } from "@/lib/types";
import { useReadinessStream } from "@/lib/useReadinessStream";
import { ReportView } from "./ReportView";
import { ThinkingPanel } from "./ThinkingPanel";
import { TrendCharts } from "./TrendCharts";

function metaLine(saved: SavedReport) {
  const u = saved.usage ?? {};
  const totalIn = (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
  return [
    `Report for ${saved.date}`,
    `generated ${new Date(saved.generated_at).toLocaleString()}`,
    saved.model,
    saved.effort && `effort ${saved.effort}`,
    saved.duration_ms && `${(saved.duration_ms / 1000).toFixed(1)}s`,
    u.output_tokens && `${totalIn.toLocaleString()} in / ${u.output_tokens.toLocaleString()} out`,
    u.cache_read_input_tokens && `${u.cache_read_input_tokens.toLocaleString()} from cache`,
    saved.cached && "loaded from saved report",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function Dashboard({ initialNotice, initialError }: { initialNotice?: string; initialError?: string }) {
  const [days, setDays] = useState<DayRow[] | null>(null);
  const [saved, setSaved] = useState<SavedReport | null>(null);
  const [dates, setDates] = useState<string[]>([]);
  const [effort, setEffort] = useState<Effort>("medium");
  const [busy, setBusy] = useState<string | null>(null); // label of the running action
  const [error, setError] = useState<string | null>(initialError ?? null);
  const [notice, setNotice] = useState<string | null>(initialNotice ?? null);

  const refreshDates = useCallback(async () => setDates((await api.reportDates()).slice().reverse()), []);

  const onStreamDone = useCallback(
    (report: SavedReport) => {
      setSaved(report);
      void refreshDates();
    },
    [refreshDates],
  );
  const { state: stream, start: startStream } = useReadinessStream(onStreamDone);
  const streaming = stream.status === "streaming";

  const loadReport = useCallback(async () => {
    setBusy("Loading report…");
    try {
      setSaved(await api.readiness()); // saved report, or generates one if today has none
      await refreshDates();
    } finally {
      setBusy(null);
    }
  }, [refreshDates]);

  // The Whoop sign-in result arrives as query params (read in app/page.tsx).
  // It's already in state, so just remove it from the address bar.
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  // Initial load
  useEffect(() => {
    (async () => {
      try {
        const d = await api.days();
        setDays(d);
        if (d.length > 0) await loadReport();
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [loadReport]);

  const sync = async () => {
    setError(null);
    setBusy("Syncing the last 30 days from Whoop…");
    try {
      const res = await api.sync(30);
      setDays(await api.days());
      setNotice(`Synced ${res.counts.recovery} recoveries, ${res.counts.sleep} sleeps, ${res.counts.workouts} workouts.`);
      await loadReport();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const regenerate = () => {
    setError(null);
    setNotice(null);
    startStream(effort);
  };

  const pickDate = async (date: string | null) => {
    if (!date) return;
    try {
      setSaved(await api.report(date));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const disabled = Boolean(busy) || streaming;
  const streamError = stream.status === "error" ? stream.error : null;
  const shownReport = streaming ? stream.partial : saved?.report;

  return (
    <Box as="main" maxWidth={1000} marginX="auto" paddingX="md" paddingY="lg">
      <Stack gap="md">
        <Stack direction={{ base: "column", md: "row" }} gap="sm" align="center" justify="between">
          <Text as="h1" size="lg" weight="semibold">
            Today&apos;s readiness
          </Text>
          <Stack direction="row" gap="sm" align="center" wrap>
            {dates.length > 0 && (
              <Select value={saved?.date ?? null} onValueChange={pickDate} size="sm" disabled={disabled} aria-label="Report date">
                <Select.Trigger />
                <Select.Content>
                  {dates.map((d) => (
                    <Select.Item key={d} value={d}>
                      {d}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            )}
            <Button variant="secondary" size="sm" onClick={sync} disabled={disabled}>
              Sync Whoop
            </Button>
            <Select value={effort} onValueChange={(v) => v && setEffort(v as Effort)} size="sm" disabled={disabled} aria-label="Effort">
              <Select.Trigger />
              <Select.Content>
                {EFFORTS.map((e) => (
                  <Select.Item key={e} value={e}>
                    Effort: {e}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
            <Button variant="primary" size="sm" onClick={regenerate} disabled={disabled}>
              Regenerate report
            </Button>
          </Stack>
        </Stack>

        {(error || streamError) && (
          <Alert severity="error">
            <Alert.Icon />
            <Alert.Body>
              <Alert.Content>{error ?? streamError}</Alert.Content>
            </Alert.Body>
          </Alert>
        )}
        {notice && !busy && (
          <Alert severity="success">
            <Alert.Icon />
            <Alert.Body>
              <Alert.Content>{notice}</Alert.Content>
            </Alert.Body>
          </Alert>
        )}

        {streaming ? (
          <ThinkingIndicator
            variant="dots"
            label={`Claude is analysing at effort "${stream.effort}"…`}
            showElapsed
          />
        ) : busy ? (
          <Loading size="sm" label={busy} />
        ) : saved ? (
          <Text size="xs" color="tertiary">
            {metaLine(saved)}
          </Text>
        ) : null}

        {days?.length === 0 && (
          <EmptyState>
            <EmptyState.Title>No Whoop data yet</EmptyState.Title>
            <EmptyState.Description>
              Connect your account, then sync your last 30 days.
            </EmptyState.Description>
            <EmptyState.Actions>
              <Button as="a" href="/api/auth/whoop" variant="secondary">
                Connect Whoop
              </Button>
              <Button onClick={sync}>Sync Whoop</Button>
            </EmptyState.Actions>
          </EmptyState>
        )}

        {streaming ? (
          <ThinkingPanel key="live" text={stream.thinking} live={!stream.partial} />
        ) : (
          // A different key remounts the panel, so a finished report starts collapsed.
          saved && (
            <ThinkingPanel
              key={saved.generated_at}
              text={saved.thinking}
              thinkingTokens={saved.usage?.output_tokens_details?.thinking_tokens}
            />
          )
        )}

        {shownReport && <ReportView report={shownReport} />}
        {days && days.length > 0 && <TrendCharts days={days} />}
      </Stack>
    </Box>
  );
}
