import assert from "node:assert/strict";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { toTranscript } from "./transcript.js";

// One saved turn as the API history stores it: the question, the date note, two tool rounds, the answer.
const history: Anthropic.Beta.BetaMessageParam[] = [
  { role: "user", content: "How did I sleep?" },
  { role: "system", content: "Today is Tuesday 2026-03-03." },
  {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "Check memory and the data.", signature: "sig" },
      { type: "tool_use", id: "t1", name: "memory", input: { command: "view", path: "/memories" } },
    ],
  },
  { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "(empty)" }] },
  {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "", signature: "sig" }, // thinking with display "omitted" is empty
      { type: "tool_use", id: "t2", name: "get_sleep_details", input: { date: "2026-03-03" } },
    ],
  },
  { role: "user", content: [{ type: "tool_result", tool_use_id: "t2", content: "{}" }] },
  { role: "assistant", content: [{ type: "text", text: "You slept 8 hours." }] },
];

test("one user item and one assistant reply per turn", () => {
  assert.deepEqual(toTranscript(history), [
    { role: "user", text: "How did I sleep?" },
    {
      role: "assistant",
      text: "You slept 8 hours.",
      thinking: "Check memory and the data.",
      tools: [
        { id: "t1", name: "memory", input: { command: "view", path: "/memories" } },
        { id: "t2", name: "get_sleep_details", input: { date: "2026-03-03" } },
      ],
    },
  ]);
});

test("system messages never show up in the chat", () => {
  const items = toTranscript(history);
  assert.ok(items.every((i) => !i.text.includes("Today is")));
});

test("a second turn starts a new reply", () => {
  const items = toTranscript([...history, { role: "user", content: "And yesterday?" }, { role: "assistant", content: "6 hours." }]);
  assert.deepEqual(
    items.map((i) => [i.role, i.text]),
    [
      ["user", "How did I sleep?"],
      ["assistant", "You slept 8 hours."],
      ["user", "And yesterday?"],
      ["assistant", "6 hours."],
    ],
  );
});
