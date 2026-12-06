"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Chip, ConversationList, EmptyState, Prompt, Stack, Text } from "@fragments-sdk/ui";
import { chatApi, sendChatMessage, type ChatMeta, type TranscriptItem, type TurnUsage } from "@/lib/chat";
import { ChatMessage } from "./ChatMessage";
import styles from "./CoachChat.module.css";

const SUGGESTIONS = [
  "Why was my recovery low on my worst day this month?",
  "How does my sleep compare on workout days vs rest days?",
  "Am I training too often? Look at the last two weeks.",
  "What's my bedtime pattern, and does it affect my HRV?",
];

type Assistant = Extract<TranscriptItem, { role: "assistant" }>;

export function CoachChat() {
  const [chats, setChats] = useState<ChatMeta[]>([]);
  const [chatId, setChatId] = useState<string | undefined>();
  const [items, setItems] = useState<TranscriptItem[]>([]);
  const [draft, setDraft] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUsage, setLastUsage] = useState<{ usage: TurnUsage; iterations: number } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refreshChats = useCallback(async () => setChats(await chatApi.list()), []);

  useEffect(() => {
    (async () => {
      try {
        setChats(await chatApi.list());
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, []);

  // Leaving the page aborts a running turn; the backend then cancels the Claude call.
  useEffect(() => () => abortRef.current?.abort(), []);

  const openChat = async (id: string) => {
    if (streaming) return;
    setError(null);
    setLastUsage(null);
    try {
      const chat = await chatApi.get(id);
      setChatId(chat.id);
      setItems(chat.transcript);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const newChat = () => {
    if (streaming) return;
    setChatId(undefined);
    setItems([]);
    setError(null);
    setLastUsage(null);
  };

  // Applies an update to the assistant reply currently being streamed (always the last item).
  const updateReply = (fn: (reply: Assistant) => Assistant) =>
    setItems((prev) => {
      const last = prev.at(-1);
      return last?.role === "assistant" ? [...prev.slice(0, -1), fn(last)] : prev;
    });

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || streaming) return;
    setDraft("");
    setError(null);
    setStreaming(true);
    setItems((prev) => [...prev, { role: "user", text }, { role: "assistant", text: "", thinking: "", tools: [] }]);

    const abort = new AbortController();
    abortRef.current = abort;
    try {
      await sendChatMessage(
        { chat_id: chatId, text },
        {
          onChat: (chat) => setChatId(chat.id),
          onText: (delta) => updateReply((r) => ({ ...r, text: r.text + delta })),
          onThinking: (delta) => updateReply((r) => ({ ...r, thinking: r.thinking + delta })),
          onToolStart: (tool) => updateReply((r) => ({ ...r, tools: [...r.tools, tool] })),
          onToolEnd: (tool) =>
            updateReply((r) => ({ ...r, tools: r.tools.map((t) => (t.id === tool.id ? { ...t, summary: tool.summary } : t)) })),
          onDone: (info) => setLastUsage(info),
          onError: (message) => setError(message),
        },
        abort.signal,
      );
      await refreshChats();
    } catch (e) {
      if (!abort.signal.aborted) setError((e as Error).message);
    } finally {
      setStreaming(false);
    }
  };

  return (
    <div className={styles.layout}>
      {/* Conversation list */}
      <nav className={styles.sidebar} aria-label="Conversations">
        <Stack gap="xs">
          <Button variant="secondary" size="sm" fullWidth onClick={newChat} disabled={streaming}>
            New chat
          </Button>
          {chats.map((c) => (
            <Button
              key={c.id}
              variant={c.id === chatId ? "secondary" : "ghost"}
              size="sm"
              fullWidth
              onClick={() => openChat(c.id)}
              disabled={streaming}
            >
              <Text size="sm" truncate>
                {c.title}
              </Text>
            </Button>
          ))}
        </Stack>
      </nav>

      {/* Conversation */}
      <main className={styles.main}>
        <ConversationList
          autoScroll="smart"
          className={styles.conversation}
          emptyState={
            <EmptyState>
              <EmptyState.Title>Ask your coach</EmptyState.Title>
              <EmptyState.Description>
                Claude reads your Whoop data with tools and answers with specifics.
              </EmptyState.Description>
              <EmptyState.Actions>
                <Stack direction="row" gap="xs" wrap justify="center">
                  {SUGGESTIONS.map((s) => (
                    <Chip key={s} variant="outline" size="sm" onClick={() => send(s)}>
                      {s}
                    </Chip>
                  ))}
                </Stack>
              </EmptyState.Actions>
            </EmptyState>
          }
        >
          {items.map((item, i) => (
            <ChatMessage key={i} item={item} streaming={streaming && i === items.length - 1} />
          ))}
        </ConversationList>

        <div className={styles.composer}>
          <Stack gap="xs">
            {error && (
              <Alert severity="error">
                <Alert.Icon />
                <Alert.Body>
                  <Alert.Content>{error}</Alert.Content>
                </Alert.Body>
              </Alert>
            )}
            <Prompt
              value={draft}
              onChange={setDraft}
              onSubmit={send}
              loading={streaming}
              disabled={streaming}
              placeholder="Ask about your sleep, recovery or training…"
            >
              <Prompt.Textarea />
              <Prompt.Toolbar>
                <Prompt.Actions />
                <Prompt.Info>
                  <Prompt.Submit />
                </Prompt.Info>
              </Prompt.Toolbar>
            </Prompt>
            {lastUsage && (
              <Text size="2xs" color="tertiary">
                Last answer: {lastUsage.iterations} Claude call{lastUsage.iterations === 1 ? "" : "s"} ·{" "}
                {lastUsage.usage.output_tokens.toLocaleString()} tokens out ·{" "}
                {lastUsage.usage.cache_read_input_tokens.toLocaleString()} read from cache
              </Text>
            )}
          </Stack>
        </div>
      </main>
    </div>
  );
}
