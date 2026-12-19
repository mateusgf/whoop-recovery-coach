// The memory tool is a safety boundary: Claude chooses the paths, so these tests check that
// nothing can be written outside the memory folder. Each test gets its own temporary folder.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { createMemoryTool } from "./memory.js";

let dir: string;
let ended: string[];
let memory: Awaited<ReturnType<typeof createMemoryTool>>;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "coach-memory-"));
  ended = [];
  memory = await createMemoryTool({ onToolStart: () => {}, onToolEnd: (_id, _name, summary) => ended.push(summary) }, dir);
});

afterEach(() => rm(dir, { recursive: true, force: true }));

test("create writes the file under <dir>/memories and reports it", async () => {
  await memory.run({ command: "create", path: "/memories/goals.md", file_text: "- Half marathon" });
  assert.equal(await readFile(join(dir, "memories", "goals.md"), "utf8"), "- Half marathon");
  assert.deepEqual(ended, ["Saved /memories/goals.md"]);
});

test("view lists what was saved", async () => {
  await memory.run({ command: "create", path: "/memories/goals.md", file_text: "x" });
  const listing = await memory.run({ command: "view", path: "/memories" });
  assert.match(String(listing), /\/memories\/goals\.md/);
});

test("str_replace edits a file in place", async () => {
  await memory.run({ command: "create", path: "/memories/health.md", file_text: "knee: sore" });
  await memory.run({ command: "str_replace", path: "/memories/health.md", old_str: "sore", new_str: "fine" });
  assert.equal(await readFile(join(dir, "memories", "health.md"), "utf8"), "knee: fine");
});

test("refuses paths outside /memories", async () => {
  await assert.rejects(memory.run({ command: "create", path: "/etc/evil.md", file_text: "x" }), /must start with \/memories/);
  await assert.rejects(memory.run({ command: "create", path: "/memories/../evil.md", file_text: "x" }), /escape/);
  assert.equal(existsSync(join(dir, "evil.md")), false);
});

test("refuses to follow a symlink out of the memory folder", async () => {
  const outside = await mkdtemp(join(tmpdir(), "coach-outside-"));
  try {
    await symlink(outside, join(dir, "memories", "link"));
    await assert.rejects(memory.run({ command: "create", path: "/memories/link/evil.md", file_text: "x" }), /symlink/);
    assert.equal(existsSync(join(outside, "evil.md")), false);
  } finally {
    await rm(outside, { recursive: true, force: true });
  }
});

test("refuses writes over the size cap, and tells Claude why", async () => {
  await assert.rejects(
    memory.run({ command: "create", path: "/memories/big.md", file_text: "x".repeat(4001) }),
    /under 4000 characters/,
  );
  assert.equal(existsSync(join(dir, "memories", "big.md")), false);
  assert.match(ended[0], /^failed: Too long/);
});
