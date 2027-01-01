#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { ciExecFile, resolveCiBinary } from "./ci-env.ts";
import { walkRepoFiles } from "./ci-fs.ts";
import { runCountSuppressionsCli } from "./count-suppressions.ts";
import { sonarjsEslintArgs } from "./lint-sonarjs.ts";
import { listShellScriptPaths } from "./shell-scripts.ts";
import { ensureShellcheckBinary } from "./shellcheck-release.ts";

const BashBin = resolveCiBinary("bash");
const BunBin = resolveCiBinary("bun");
const NodeBin = process.execPath;
const emptySkip = new Set<string>();

const toolPathPrefix = `${dirname(NodeBin)}:${dirname(BunBin)}`;

for (const file of listShellScriptPaths()) {
  ciExecFile(BashBin, ["-n", file]);
}

const shellcheckBin = ensureShellcheckBinary();
const shellScripts = listShellScriptPaths();
if (shellScripts.length > 0) {
  ciExecFile(shellcheckBin, ["-x", ...shellScripts]);
}

const todoPattern = /\b(TODO|FIXME)\b/;
for (const file of walkRepoFiles("src", {
  extensions: [".ts"],
  skipDirNames: emptySkip,
})) {
  const content = readFileSync(file, "utf8");
  if (todoPattern.test(content)) {
    throw new Error(`Found TODO/FIXME comments in ${file}`);
  }
}

ciExecFile(BunBin, ["x", "oxlint", "-c", ".oxlintrc.json", "src", "scripts", "tests"], {
  pathPrefix: toolPathPrefix,
});

// SonarJS lane on TypeScript 6 (docs/adr/0006); installed separately from the root.
ciExecFile(NodeBin, sonarjsEslintArgs([]), { pathPrefix: toolPathPrefix });

runCountSuppressionsCli(import.meta.url, []);

ciExecFile(BunBin, ["test", "scripts/gate-self.test.ts", "scripts/update-formula.test.ts"], {
  pathPrefix: toolPathPrefix,
});

ciExecFile(BunBin, ["run", "lint:md"], {
  pathPrefix: toolPathPrefix,
});

ciExecFile(BunBin, ["run", "lint:md-links"], {
  pathPrefix: toolPathPrefix,
});

ciExecFile(BunBin, ["run", "lint:adr"], {
  pathPrefix: toolPathPrefix,
});

ciExecFile(BunBin, ["run", "check:no-claude-md"], {
  pathPrefix: toolPathPrefix,
});

ciExecFile(BunBin, ["test", "scripts/check-no-claude-md.test.ts"], {
  pathPrefix: toolPathPrefix,
});