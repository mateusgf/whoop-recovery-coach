// The coach chat: an agent loop where Claude decides which data tools to call.
// The SDK's Tool Runner does the loop: call Claude → run the tools it asked for →
// send the results back → repeat until Claude answers without calling a tool.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import "../config.js"; // loads .env before the client is constructed
import { CoachError, MODEL } from "./readiness.js";
import { createMemoryTool } from "./memory.js";
import { coachTools, loadCoachData, localDate, type CoachData } from "./tools.js";

const client = new Anthropic();

// Frozen (no dates or user data in it) so it stays in the prompt cache across conversations.
const COACH_PROMPT = `You are a recovery and training coach. You have tools that read the user's Whoop data
(recovery, HRV, resting heart rate, sleep, strain, workouts) and their saved daily readiness reports.

How to work:
- Look at the data before answering. Don't guess numbers; fetch them. Call several tools at once when
  the calls don't depend on each other.
- Use get_data_overview first when the question uses relative dates like "yesterday" or "last week".
- Compare against the person's own baseline (compare_to_baseline), not population norms.
- Be concrete: cite dates and values. Keep answers short and skimmable; use a small table when
  comparing several days.
- If the data can't answer the question (e.g. it doesn't record alcohol or stress), say so and say
  what would help.

Memory: you have a memory tool that keeps files between conversations.
- At the start of a conversation, view /memories to recall what you know about the person.
- Save things that will matter in later conversations: goals and events (with dates), injuries or
  illness, training plans, preferences about how you answer, and whether past advice worked.
- Start each entry with the date it was noted (today's date is given after each user message).
- Save a preference only if the person says it applies generally. A one-off request ("answer in
  two sentences") is about that question, not a lasting preference.
- Don't save numbers you can fetch from the data tools, or small talk.
- Keep it short and organised: a few topic files (e.g. profile.md, goals.md), updated in place
  with dated entries. Remove things that are no longer true.
- Never store passwords, tokens or other secrets.

Stay within wellness and training guidance. Do not diagnose medical conditions; if something looks
unusual and persistent, suggest talking to a healthcare professional.`;

/** Called around every tool execution, so the route can show tool activity in the UI. */
export interface ToolHooks {
  onToolStart: (id: string, name: string, input: unknown) => void;
  onToolEnd: (id: string, name: string, summary: string) => void;
}

/**
 * Adapts the shared coach tools (tools.ts) for the Claude API: betaZodTool turns each Zod schema
 * into the tool's JSON Schema and gives the Tool Runner a run() to call. mcp/server.ts does the
 * same job for MCP.
 */
function toClaudeTools(data: CoachData, hooks: ToolHooks) {
  return coachTools.map((def) =>
    betaZodTool({
      name: def.name,
      description: def.description,
      inputSchema: def.inputSchema,
      run: async (input, context) => {
        const id = context?.toolUse.id ?? def.name;
        hooks.onToolStart(id, def.name, input);
        const { result, summary } = await def.run(input, data);
        hooks.onToolEnd(id, def.name, summary);
        return JSON.stringify(result);
      },
    }),
  );
}

function todayNote(now = new Date()): string {
  const weekday = now.toLocaleDateString("en-GB", { weekday: "long" });
  return `Today is ${weekday} ${localDate(now)}.`;
}

export interface ChatHandlers extends ToolHooks {
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
}

export interface ChatTurnResult {
  messages: Anthropic.Beta.BetaMessageParam[];
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number };
  iterations: number;
  stop_reason: string | null;
}

/**
 * Runs one user turn: may involve several Claude calls (one per tool round).
 * `history` must be passed back exactly as returned last time: Opus 5.5's thinking blocks
 * are tied to the conversation, so earlier turns must never be edited (append only).
 */
export async function runChatTurn(
  history: Anthropic.Beta.BetaMessageParam[],
  userText: string,
  handlers: ChatHandlers,
  signal?: AbortSignal,
): Promise<ChatTurnResult> {
  const tools = [...toClaudeTools(await loadCoachData(), handlers), await createMemoryTool(handlers)];

  const runner = client.beta.messages.toolRunner(
    {
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort: "medium" },
      // Automatic caching: caches the whole prefix up to the last message, so each tool round
      // and each new turn re-reads system + tools + earlier conversation from cache.
      cache_control: { type: "ephemeral" },
      system: COACH_PROMPT,
      tools,
      // The date goes in a mid-conversation system message, not in the system prompt (which would
      // break the cache every day) or in the user's text (which the transcript shows).
      messages: [...history, { role: "user", content: userText }, { role: "system", content: todayNote() }],
      max_iterations: 10, // safety cap on tool rounds per user turn
      stream: true,
    },
    { signal },
  );

  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  let iterations = 0;
  let stopReason: string | null = null;

  // Outer loop: one iteration per Claude call. Inner: that call's stream events.
  for await (const stream of runner) {
    stream.on("thinking", (delta) => handlers.onThinking(delta));
    stream.on("text", (delta) => handlers.onText(delta));
    const message = await stream.finalMessage();

    iterations++;
    stopReason = message.stop_reason;
    usage.input_tokens += message.usage.input_tokens;
    usage.output_tokens += message.usage.output_tokens;
    usage.cache_read_input_tokens += message.usage.cache_read_input_tokens ?? 0;
    usage.cache_creation_input_tokens += message.usage.cache_creation_input_tokens ?? 0;

    // The runner doesn't apply these rules itself: check before it runs this turn's tools.
    if (message.stop_reason === "refusal") break;
    if (message.stop_reason === "max_tokens" && message.content.some((b) => b.type === "tool_use")) {
      throw new CoachError("A tool call was cut off by max_tokens");
    }
  }

  return { messages: [...runner.params.messages], usage, iterations, stop_reason: stopReason };
}
