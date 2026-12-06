// Client for the coach chat API (backend: src/routes/chat.ts).

export interface ToolCallView {
  id: string;
  name: string;
  input: unknown;
  summary?: string; // set when the tool has finished
}

export type TranscriptItem =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; thinking: string; tools: ToolCallView[] };

export interface ChatMeta {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface TurnUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
}

export interface ChatStreamHandlers {
  onChat: (chat: { id: string; title: string }) => void;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
  onToolStart: (tool: { id: string; name: string; input: unknown }) => void;
  onToolEnd: (tool: { id: string; name: string; summary: string }) => void;
  onDone: (info: { usage: TurnUsage; iterations: number; stop_reason: string | null }) => void;
  onError: (message: string) => void;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const chatApi = {
  list: () => getJson<ChatMeta[]>("/chats"),
  get: (id: string) => getJson<ChatMeta & { transcript: TranscriptItem[] }>(`/chats/${id}`),
};

/**
 * POSTs a message and reads the Server-Sent Events reply. EventSource only supports GET,
 * so this parses the stream by hand: events are separated by a blank line, and each
 * has an "event: <name>" line and a "data: <json>" line.
 */
export async function sendChatMessage(
  body: { chat_id?: string; text: string },
  handlers: ChatStreamHandlers,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch("/api/chats/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    handlers.onError(err.error ?? `HTTP ${res.status}`);
    return;
  }

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let boundary: number;
    while ((boundary = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      let event = "message";
      let data = "";
      for (const line of frame.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7);
        else if (line.startsWith("data: ")) data += line.slice(6);
      }
      const payload = data ? JSON.parse(data) : null;
      switch (event) {
        case "chat": handlers.onChat(payload); break;
        case "text": handlers.onText(payload); break;
        case "thinking": handlers.onThinking(payload); break;
        case "tool_start": handlers.onToolStart(payload); break;
        case "tool_end": handlers.onToolEnd(payload); break;
        case "done": handlers.onDone(payload); break;
        case "error": handlers.onError(payload.error); break;
      }
    }
  }
}
