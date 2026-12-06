import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
// Vendored inside the SDK (the same parser it uses for streamed tool input).
import { partialParse } from "@anthropic-ai/sdk/_vendor/partial-json-parser/parser";
import { z } from "zod";
import "../config.js"; // loads .env, so it must be evaluated before the client is constructed
import { baselineStats, type DayRow } from "./metrics.js";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment

export const MODEL = "claude-opus-5-5";

// Structured outputs: Claude's reply is constrained to this schema, and the SDK
// parses and validates it into `parsed_output`.
export const ReadinessReport = z.object({
  readiness_score: z.number().int().describe("0-100, your overall readiness assessment for today"),
  verdict: z.enum(["push", "maintain", "recover"]),
  headline: z.string().describe("One sentence summary, max ~15 words"),
  key_factors: z.array(
    z.object({
      metric: z.string(),
      observation: z.string().describe("What the number is vs. the person's own baseline"),
      impact: z.enum(["positive", "neutral", "negative"]),
    }),
  ),
  training_suggestion: z.string().describe("Concrete suggestion for today's training"),
  recovery_tips: z.array(z.string()),
  caveats: z.array(z.string()).describe("Data gaps, calibration periods, or low-confidence signals"),
});
export type ReadinessReport = z.infer<typeof ReadinessReport>;

// Kept byte-for-byte stable so it can be served from the prompt cache.
const SYSTEM_PROMPT = `You are a recovery and training coach analysing data from the user's Whoop band.

How to reason:
- Always compare today against the person's OWN baseline (mean and SD provided), not population norms.
  A value more than 1 SD from their mean is notable.
- HRV (rMSSD) and resting heart rate are the strongest recovery signals. A rise in respiratory rate
  together with low HRV can point to illness or overreaching.
- Weigh the strain of the last few days against sleep: accumulated strain with short sleep is a red flag.
- Whoop's own recovery score is one input, not the answer. You may disagree with it if other signals justify it.
- Say so explicitly when data is missing or the device is still calibrating.

Stay within wellness and training guidance. Do not diagnose medical conditions. If the data suggests
something unusual and persistent, suggest the person talk to a healthcare professional.`;

export class CoachError extends Error {}

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

/**
 * Builds the request shared by the one-shot and streaming paths. Keeping it identical
 * matters for caching: thinking/effort settings are part of the cached prefix.
 */
function buildRequest(rows: DayRow[], effort: Effort) {
  if (rows.length === 0) throw new CoachError("No Whoop data synced yet — call POST /sync first");

  const today = rows[rows.length - 1];
  const history = rows.slice(0, -1);
  const baseline = baselineStats(history);

  // History and baseline only change when a new day starts, so they go first and get a
  // cache breakpoint. Today's row changes during the day (strain), so it comes after it.
  const historyBlock = `## Baseline (previous ${history.length} days)
${JSON.stringify(baseline, null, 2)}

## Daily history (oldest first)
${JSON.stringify(history)}`;

  const todayBlock = `## Today (${today.date})
${JSON.stringify(today, null, 2)}

Assess my readiness for today.`;

  return {
    model: MODEL,
    max_tokens: 16000,
    // Beta namespace because `fallbacks` is a beta parameter: if a safety classifier
    // declines the request, the API re-runs it on a suitable fallback model itself.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // Opus 5.5 always thinks (adaptive): it decides per request whether thinking is worth it.
    // "summarized" returns a readable summary of that thinking (the default returns empty text).
    thinking: { type: "adaptive", display: "summarized" },
    output_config: {
      // Whether an effort change invalidates the cache is model-specific (on Opus 5.5 the
      // history cache survived medium→low in testing). Check usage.cache_read_input_tokens.
      effort,
      format: betaZodOutputFormat(ReadinessReport),
    },
    // Breakpoint 1: system prompt (+ output schema), stable across days.
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: [
          // Breakpoint 2: history, stable within a day. Regenerating reads it from cache.
          { type: "text", text: historyBlock, cache_control: { type: "ephemeral" } },
          { type: "text", text: todayBlock },
        ],
      },
    ],
  } satisfies Anthropic.Beta.MessageCreateParamsNonStreaming;
}

/** Always check stop_reason before trusting the content. */
function extractReport(response: { stop_reason: string | null; stop_details?: { explanation?: string | null } | null; parsed_output?: ReadinessReport | null }): ReadinessReport {
  if (response.stop_reason === "refusal") {
    throw new CoachError(`Claude declined the request: ${response.stop_details?.explanation ?? "no details"}`);
  }
  if (response.stop_reason === "max_tokens") {
    throw new CoachError("Response was cut off by max_tokens");
  }
  if (!response.parsed_output) {
    throw new CoachError("Claude's response did not match the ReadinessReport schema");
  }
  return response.parsed_output;
}

export interface ReadinessResult {
  report: ReadinessReport;
  usage: Anthropic.Beta.BetaUsage;
  thinking: string;
  effort: Effort;
  duration_ms: number;
}

const thinkingText = (content: Anthropic.Beta.BetaContentBlock[]) =>
  content.flatMap((b) => (b.type === "thinking" ? [b.thinking] : [])).join("\n\n");

/** One-shot: waits for the whole response. */
export async function generateReadiness(rows: DayRow[], effort: Effort = "medium"): Promise<ReadinessResult> {
  const started = Date.now();
  const response = await client.beta.messages.parse(buildRequest(rows, effort));
  return {
    report: extractReport(response),
    usage: response.usage,
    thinking: thinkingText(response.content),
    effort,
    duration_ms: Date.now() - started,
  };
}

export interface StreamHandlers {
  onThinking: (delta: string) => void;
  /** Best-effort parse of the JSON received so far; fields fill in as they stream. */
  onPartial: (partial: unknown) => void;
}

/** Streaming: same request, but reports thinking and partial output as they arrive. */
export async function streamReadiness(
  rows: DayRow[],
  effort: Effort,
  handlers: StreamHandlers,
  signal?: AbortSignal,
): Promise<ReadinessResult> {
  const started = Date.now();
  const stream = client.beta.messages.stream(buildRequest(rows, effort), { signal });

  stream.on("thinking", (delta) => handlers.onThinking(delta));
  // With structured outputs the answer arrives as JSON text deltas. partialParse turns an
  // incomplete JSON string like '{"headline":"Solid reb' into { headline: "Solid reb" }.
  stream.on("text", (_delta, snapshot) => {
    try {
      handlers.onPartial(partialParse(snapshot));
    } catch {
      // Not parseable yet (e.g. only "{" so far): wait for more.
    }
  });

  const response = await stream.finalMessage();
  return {
    report: extractReport(response),
    usage: response.usage,
    thinking: thinkingText(response.content),
    effort,
    duration_ms: Date.now() - started,
  };
}
