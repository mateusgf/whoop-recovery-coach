"use client";

import { Badge, Box, Card, Grid, List, Stack, Text } from "@fragments-sdk/ui";
import type { Impact, PartialReport, Verdict } from "@/lib/types";

const VERDICT: Record<Verdict, { label: string; variant: "success" | "warning" | "error" }> = {
  push: { label: "Push", variant: "success" },
  maintain: { label: "Maintain", variant: "warning" },
  recover: { label: "Recover", variant: "error" },
};

// Symbol + word, so impact never relies on color alone.
const IMPACT: Record<Impact, { label: string; variant: "success" | "dim" | "error" }> = {
  positive: { label: "▲ Positive", variant: "success" },
  neutral: { label: "● Neutral", variant: "dim" },
  negative: { label: "▼ Negative", variant: "error" },
};

/** Renders a finished report, or a partial one while it streams in. */
export function ReportView({ report }: { report: PartialReport }) {
  const verdict = report.verdict ? VERDICT[report.verdict] : undefined;

  return (
    <Stack gap="md">
      <Card padding="lg">
        <Stack direction={{ base: "column", md: "row" }} gap="lg" align="center">
          <Text size="4xl" weight="bold" tabularNums>
            {report.readiness_score ?? "…"}
            <Text size="lg" color="tertiary">
              /100
            </Text>
          </Text>
          <Stack gap="xs">
            {verdict && (
              <span>
                <Badge variant={verdict.variant} dot>
                  {verdict.label}
                </Badge>
              </span>
            )}
            <Text as="p" size="lg">
              {report.headline}
            </Text>
          </Stack>
        </Stack>
      </Card>

      <Card>
        <Card.Header>
          <Card.Title>Today&apos;s training</Card.Title>
        </Card.Header>
        <Card.Body>
          <Text as="p" size="md">
            {report.training_suggestion ?? ""}
          </Text>
        </Card.Body>
      </Card>

      <Card>
        <Card.Header>
          <Card.Title>Key factors</Card.Title>
        </Card.Header>
        <Card.Body>
          <Stack gap="md">
            {(report.key_factors ?? []).map((f, i) => (
              <Stack key={i} direction={{ base: "column", md: "row" }} gap="sm">
                <Box minWidth={110}>
                  {f.impact && (
                    <Badge variant={IMPACT[f.impact].variant} size="sm">
                      {IMPACT[f.impact].label}
                    </Badge>
                  )}
                </Box>
                <Stack gap="xs">
                  <Text weight="semibold">{f.metric}</Text>
                  <Text as="p" size="sm" color="secondary">
                    {f.observation}
                  </Text>
                </Stack>
              </Stack>
            ))}
          </Stack>
        </Card.Body>
      </Card>

      {(report.recovery_tips || report.caveats) && (
        <Grid columns={{ base: 1, md: 2 }} gap="md">
          <Card>
            <Card.Header>
              <Card.Title>Recovery tips</Card.Title>
            </Card.Header>
            <Card.Body>
              <List variant="disc">
                {(report.recovery_tips ?? []).map((t, i) => (
                  <List.Item key={i}>{t}</List.Item>
                ))}
              </List>
            </Card.Body>
          </Card>
          <Card>
            <Card.Header>
              <Card.Title>Caveats</Card.Title>
            </Card.Header>
            <Card.Body>
              <List variant="disc">
                {(report.caveats ?? []).map((t, i) => (
                  <List.Item key={i}>{t}</List.Item>
                ))}
              </List>
            </Card.Body>
          </Card>
        </Grid>
      )}
    </Stack>
  );
}
