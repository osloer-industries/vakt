import { readFileSync } from "node:fs";
import { walkRepoFiles } from "./ci-fs.ts";

const SHEBANG_SHELL =
  /^#![^\r\n]*\/(env\s+)?(bash|sh)(\s|(?::\s*-.*)?$)/;

/** Repo-owned shell scripts: `*.sh`, `*.bash`, or a bash/sh shebang (e.g. Husky hooks). */
export function listShellScriptPaths(): string[] {
  const paths = new Set<string>();

  for (const ext of [".sh", ".bash"] as const) {
    for (const file of walkRepoFiles(".", { extensions: [ext] })) {
      paths.add(file);
    }
  }

  for (const file of walkRepoFiles(".")) {
    if (paths.has(file)) {
      continue;
    }
    if (file.endsWith(".bats")) {
      continue;
    }
    let head: string;
    try {
      head = readFileSync(file, "utf8").slice(0, 256);
    } catch {
      continue;
    }
    const firstLine = head.split("\n")[0] ?? "";
    if (SHEBANG_SHELL.test(firstLine)) {
      paths.add(file);
    }
  }

  const owned = [...paths].filter(
    (file) => !file.startsWith(".husky/_/") && !file.includes("/.husky/_/"),
  );
  return owned.toSorted((a, b) => a.localeCompare(b));
}