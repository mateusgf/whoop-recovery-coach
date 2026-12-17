// Turns the raw API history (text, thinking, tool_use and tool_result blocks across many
// messages) into what the chat UI shows: user messages and one assistant reply per turn.
import type Anthropic from "@anthropic-ai/sdk";

export interface ToolCallView {
  id: string;
  name: string;
  input: unknown;
}

export type TranscriptItem =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; thinking: string; tools: ToolCallView[] };

export function toTranscript(messages: Anthropic.Beta.BetaMessageParam[]): TranscriptItem[] {
  const items: TranscriptItem[] = [];

  for (const m of messages) {
    // System messages (e.g. today's date) are notes from the app to Claude, not part of the chat.
    if (m.role === "system") continue;
    const blocks = typeof m.content === "string" ? [{ type: "text" as const, text: m.content }] : m.content;

    if (m.role === "user") {
      // Tool results travel as user messages too, but they aren't something the person said.
      const text = blocks.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
      if (text) items.push({ role: "user", text });
      continue;
    }

    // Consecutive assistant messages (one per tool round) form a single reply.
    let reply = items.at(-1);
    if (reply?.role !== "assistant") {
      reply = { role: "assistant", text: "", thinking: "", tools: [] };
      items.push(reply);
    }
    for (const b of blocks) {
      if (b.type === "text") reply.text += (reply.text ? "\n\n" : "") + b.text;
      if (b.type === "thinking" && b.thinking) reply.thinking += (reply.thinking ? "\n\n" : "") + b.thinking;
      if (b.type === "tool_use") reply.tools.push({ id: b.id, name: b.name, input: b.input });
    }
  }
  return items;
}
