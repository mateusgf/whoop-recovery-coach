import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { FastifyPluginAsync } from "fastify";
import { runChatTurn } from "../coach/chat.js";
import { CoachError } from "../coach/readiness.js";
import { toTranscript } from "../coach/transcript.js";
import { store, type Chat } from "../store.js";

const UUID = /^[0-9a-f-]{36}$/;

export const chatRoutes: FastifyPluginAsync = async (app) => {
  app.get("/chats", async () => store.listChats());

  app.get<{ Params: { id: string } }>("/chats/:id", async (request, reply) => {
    const chat = UUID.test(request.params.id) ? await store.getChat(request.params.id) : null;
    if (!chat) return reply.code(404).send({ error: "Chat not found" });
    const { messages, ...meta } = chat;
    return { ...meta, transcript: toTranscript(messages) };
  });

  // Sends a message and streams the reply as Server-Sent Events. A POST (not GET), so the
  // browser reads it with fetch() rather than EventSource. Without chat_id a new chat starts.
  // Events: chat, thinking, text, tool_start, tool_end, done, error.
  app.post<{ Body: { chat_id?: string; text: string } }>(
    "/chats/messages",
    {
      schema: {
        body: {
          type: "object",
          required: ["text"],
          properties: {
            chat_id: { type: "string", pattern: UUID.source },
            text: { type: "string", minLength: 1, maxLength: 4000 },
          },
        },
      },
    },
    async (request, reply) => {
      const { chat_id, text } = request.body;
      const now = new Date().toISOString();
      const existing = chat_id ? await store.getChat(chat_id) : null;
      if (chat_id && !existing) return reply.code(404).send({ error: "Chat not found" });
      const chat: Chat = existing ?? {
        id: randomUUID(),
        title: text.length > 60 ? `${text.slice(0, 57)}…` : text,
        created_at: now,
        updated_at: now,
        messages: [],
      };

      reply.hijack();
      reply.raw.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      const send = (event: string, data: unknown) => reply.raw.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      const abort = new AbortController();
      reply.raw.on("close", () => abort.abort());

      send("chat", { id: chat.id, title: chat.title });
      try {
        const result = await runChatTurn(
          chat.messages,
          text,
          {
            onText: (delta) => send("text", delta),
            onThinking: (delta) => send("thinking", delta),
            onToolStart: (id, name, input) => send("tool_start", { id, name, input }),
            onToolEnd: (id, name, summary) => send("tool_end", { id, name, summary }),
          },
          abort.signal,
        );
        // Only completed turns are saved, so the stored history is always valid to replay.
        await store.saveChat({ ...chat, messages: result.messages, updated_at: new Date().toISOString() });
        app.log.info({ chat: chat.id, usage: result.usage, iterations: result.iterations }, "chat turn");
        send("done", { usage: result.usage, iterations: result.iterations, stop_reason: result.stop_reason });
      } catch (err) {
        if (abort.signal.aborted) return;
        request.log.error(err);
        const message =
          err instanceof CoachError ? err.message
          : err instanceof Anthropic.RateLimitError ? "Claude rate limit, retry shortly"
          : err instanceof Anthropic.APIError ? `Claude API error ${err.status}`
          : "Internal error";
        send("error", { error: message });
      } finally {
        reply.raw.end();
      }
    },
  );
};
