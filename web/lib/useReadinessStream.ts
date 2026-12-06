"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Effort, PartialReport, SavedReport } from "./types";

type StreamState =
  | { status: "idle" }
  | { status: "streaming"; effort: Effort; thinking: string; partial: PartialReport | null }
  | { status: "error"; error: string };

/**
 * Consumes the backend's Server-Sent Events stream (/readiness/stream):
 *   thinking → Claude's reasoning summary, as text deltas
 *   partial  → the report JSON parsed so far
 *   done     → the final saved report
 *   error    → { error }
 */
export function useReadinessStream(onDone: (report: SavedReport) => void) {
  const [state, setState] = useState<StreamState>({ status: "idle" });
  const source = useRef<EventSource | null>(null);
  const onDoneRef = useRef(onDone);
  // Keep the latest callback without restarting the stream when it changes.
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  const close = () => {
    // Important: an EventSource auto-reconnects when the server ends the stream,
    // which would start (and pay for) a second Claude call.
    source.current?.close();
    source.current = null;
  };

  const start = useCallback((effort: Effort) => {
    close();
    setState({ status: "streaming", effort, thinking: "", partial: null });
    const es = new EventSource(`/api/readiness/stream?effort=${encodeURIComponent(effort)}`);
    source.current = es;

    es.addEventListener("thinking", (e) => {
      const delta = JSON.parse(e.data) as string;
      setState((s) => (s.status === "streaming" ? { ...s, thinking: s.thinking + delta } : s));
    });
    es.addEventListener("partial", (e) => {
      const partial = JSON.parse(e.data) as PartialReport;
      setState((s) => (s.status === "streaming" ? { ...s, partial } : s));
    });
    es.addEventListener("done", (e) => {
      close();
      setState({ status: "idle" });
      onDoneRef.current(JSON.parse(e.data) as SavedReport);
    });
    // Fires for our own "error" event (has data) and for connection failures (no data).
    es.addEventListener("error", (e) => {
      close();
      const data = (e as MessageEvent).data;
      setState({ status: "error", error: data ? JSON.parse(data).error : "Connection to the server was lost" });
    });
  }, []);

  // Stop the stream if the component unmounts (the server then aborts the Claude call).
  useEffect(() => close, []);

  return { state, start };
}
