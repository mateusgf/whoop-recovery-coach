"use client";

import { Collapsible, Message, Stack, Text, ThinkingIndicator } from "@fragments-sdk/ui";
import { Markdown } from "@fragments-sdk/ui/markdown";
import type { TranscriptItem } from "@/lib/chat";
import { ToolCalls } from "./ToolCalls";

export function ChatMessage({ item, streaming = false }: { item: TranscriptItem; streaming?: boolean }) {
  if (item.role === "user") {
    return (
      <Message role="user">
        <Message.Content>{item.text}</Message.Content>
      </Message>
    );
  }

  const waiting = streaming && !item.text;
  return (
    <Message role="assistant" status={streaming ? "streaming" : "complete"}>
      <Message.Content>
        <Stack gap="sm">
          {item.thinking && !streaming && (
            <Collapsible>
              <Collapsible.Trigger>
                <Text size="xs" color="tertiary">
                  Claude&apos;s thinking
                </Text>
              </Collapsible.Trigger>
              <Collapsible.Content>
                <Text as="p" size="xs" color="tertiary" style={{ whiteSpace: "pre-wrap" }}>
                  {item.thinking}
                </Text>
              </Collapsible.Content>
            </Collapsible>
          )}
          <ToolCalls tools={item.tools} live={streaming} />
          {waiting && <ThinkingIndicator variant="dots" label={item.tools.length ? "Analysing…" : "Thinking…"} showElapsed />}
          {/* Live thinking summary until the answer starts, so the wait isn't a blank box. */}
          {waiting && item.thinking && (
            <Text as="p" size="xs" color="tertiary" lineClamp={4} style={{ whiteSpace: "pre-wrap" }}>
              {item.thinking.slice(-600)}
            </Text>
          )}
          {item.text && <Markdown content={item.text} />}
        </Stack>
      </Message.Content>
    </Message>
  );
}
