#!/usr/bin/env node
import { dirname } from "node:path";
import { ciExecFile, resolveCiBinary } from "./ci-env.ts";

const BunBin = resolveCiBinary("bun");

ciExecFile(BunBin, ["test", "src/", "evals/"], {
  pathPrefix: dirname(BunBin),
  env: { AGENTS_SECRETS_BACKEND: "env" },
});

ciExecFile(BunBin, ["run", "eval:gate"], {
  pathPrefix: dirname(BunBin),
});

ciExecFile("bash", ["-lc", "cd evals/langfuse && npm ci --ignore-scripts && npm test"], {
  pathPrefix: dirname(BunBin),
});