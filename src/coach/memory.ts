// Long-term memory for the coach, using Anthropic's memory tool (memory_20250818).
//
// Claude decides WHAT to remember (goals, injuries, preferences, how past advice worked out) and
// sends file commands: view, create, str_replace, insert, delete, rename, all on paths under
// /memories. This app decides WHERE they land and what's allowed:
// - The SDK's BetaLocalFilesystemMemoryTool maps /memories to data/memory/memories/ and refuses
//   any path (including ../ and symlinks) that would escape that folder.
// - We add a size cap per write, so one turn can't dump a huge file into every future prompt.
// data/ is git-ignored, so memory never ends up in the repo.
import { fileURLToPath } from "node:url";
import type Anthropic from "@anthropic-ai/sdk";
import { BetaLocalFilesystemMemoryTool, betaMemoryTool } from "@anthropic-ai/sdk/tools/memory/node";
import type { ToolHooks } from "./chat.js";

const MEMORY_DIR = fileURLToPath(new URL("../../data/memory", import.meta.url));
const MAX_WRITE_CHARS = 4000;

type Command = Anthropic.Beta.BetaMemoryTool20250818Command;

function checkSize(command: Command) {
  const text =
    command.command === "create" ? command.file_text
    : command.command === "str_replace" ? command.new_str
    : command.command === "insert" ? command.insert_text
    : "";
  if (text.length > MAX_WRITE_CHARS) {
    // Thrown errors go back to Claude as an is_error tool result, so it can retry with less.
    throw new Error(`Too long (${text.length} chars). Keep each memory write under ${MAX_WRITE_CHARS} characters.`);
  }
}

function describe(command: Command): string {
  switch (command.command) {
    case "view": return `Read ${command.path}`;
    case "create": return `Saved ${command.path}`;
    case "str_replace":
    case "insert": return `Updated ${command.path}`;
    case "delete": return `Deleted ${command.path}`;
    case "rename": return `Renamed ${command.old_path} → ${command.new_path}`;
  }
}

/**
 * The memory tool for the Tool Runner, reporting each command through the same hooks as the data tools.
 * `dir` is only overridden by tests, so they use a temporary folder instead of data/memory.
 */
export async function createMemoryTool(hooks: ToolHooks, dir = MEMORY_DIR) {
  // init() creates <dir>/memories with owner-only permissions (a no-op if it already exists).
  const fs = await BetaLocalFilesystemMemoryTool.init(dir);
  const tool = betaMemoryTool(fs);
  return {
    ...tool,
    run: async (command: Command, context?: Parameters<typeof tool.run>[1]) => {
      const id = context?.toolUse.id ?? "memory";
      hooks.onToolStart(id, "memory", command);
      try {
        checkSize(command);
        const result = await tool.run(command, context);
        hooks.onToolEnd(id, "memory", describe(command));
        return result;
      } catch (error) {
        hooks.onToolEnd(id, "memory", `failed: ${(error as Error).message}`);
        throw error;
      }
    },
  };
}
