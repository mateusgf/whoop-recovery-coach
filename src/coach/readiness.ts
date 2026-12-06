import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { baselineStats, type DayRow } from "./metrics.js";

const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment

const MODEL = "claude-opus-5-5";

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

export async function generateReadiness(rows: DayRow[]): Promise<{ report: ReadinessReport; usage: Anthropic.Beta.BetaUsage }> {
  if (rows.length === 0) throw new CoachError("No Whoop data synced yet — call POST /sync first");

  const today = rows[rows.length - 1];
  const history = rows.slice(0, -1);
  const baseline = baselineStats(history);

  const userContent = `## Baseline (previous ${history.length} days)
${JSON.stringify(baseline, null, 2)}

## Daily history (oldest first)
${JSON.stringify(history)}

## Today (${today.date})
${JSON.stringify(today, null, 2)}

Assess my readiness for today.`;

  // Beta namespace because `fallbacks` is a beta parameter: if a safety classifier
  // declines the request, the API re-runs it on a suitable fallback model itself.
  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // Opus 5.5 always thinks (adaptive). Effort controls how hard: try "low" vs "high" and compare.
    thinking: { type: "adaptive" },
    output_config: {
      effort: "medium",
      format: betaZodOutputFormat(ReadinessReport),
    },
    // Prompt caching: cache the system prompt (stable across days and users).
    // Note: prefixes below the model's minimum cacheable size aren't cached. Check usage.cache_* to see.
    system: [{ type: "text", text: SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: userContent }],
  });

  // Always check stop_reason before trusting the content.
  if (response.stop_reason === "refusal") {
    throw new CoachError(`Claude declined the request: ${response.stop_details?.explanation ?? "no details"}`);
  }
  if (response.stop_reason === "max_tokens") {
    throw new CoachError("Response was cut off by max_tokens");
  }
  if (!response.parsed_output) {
    throw new CoachError("Claude's response did not match the ReadinessReport schema");
  }

  return { report: response.parsed_output, usage: response.usage };
}
