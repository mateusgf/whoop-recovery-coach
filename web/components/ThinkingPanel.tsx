"use client";

import { Card, Collapsible, Text, ThinkingIndicator } from "@fragments-sdk/ui";

interface Props {
  text: string;
  live?: boolean;
  thinkingTokens?: number;
}

/** Claude's summarized thinking. Hidden when Claude chose not to think. */
export function ThinkingPanel({ text, live = false, thinkingTokens }: Props) {
  if (!text && !live) return null;
  const note = live ? "" : thinkingTokens ? ` · ${thinkingTokens.toLocaleString()} thinking tokens, summarized` : "";

  return (
    <Card variant="outlined" padding="md">
      <Collapsible defaultOpen={live}>
        <Collapsible.Trigger>
          <Text size="sm" weight="semibold" color="secondary">
            Claude&apos;s thinking{note}
          </Text>
        </Collapsible.Trigger>
        <Collapsible.Content>
          {text ? (
            <Text as="p" size="sm" color="secondary" style={{ whiteSpace: "pre-wrap" }}>
              {text}
            </Text>
          ) : (
            <ThinkingIndicator variant="dots" label="Thinking…" />
          )}
        </Collapsible.Content>
      </Collapsible>
    </Card>
  );
}
