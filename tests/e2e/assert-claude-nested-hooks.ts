import { readFileSync } from "node:fs";
import { AGENTS_DIR } from "../../src/lib/config";
import { ClaudeSettingsForPolicyHooksSchema } from "../../src/lib/schemas";
import { resolveReadableFile, userPathRoots } from "../../src/lib/safe-input";
import { parseJsonUnknown } from "../../src/lib/type-guards";

const settingsPath = process.argv[2];
if (!settingsPath) {
  console.error("usage: assert-claude-nested-hooks.ts <settings.json>");
  process.exit(2);
}

const safePath = resolveReadableFile(settingsPath, userPathRoots(AGENTS_DIR));
const doc = ClaudeSettingsForPolicyHooksSchema.parse(
  parseJsonUnknown(readFileSync(safePath, "utf8")),
);

const groups = doc.hooks?.UserPromptSubmit;
if (!groups || groups.length === 0) {
  throw new Error("missing UserPromptSubmit hooks");
}

const handler = groups[0]?.hooks[0];
if (handler?.type !== "command") {
  throw new Error("expected command hook handler");
}
if (!handler.command.includes("vakt-policy.sh")) {
  throw new Error("vakt-policy.sh not referenced in hook command");
}