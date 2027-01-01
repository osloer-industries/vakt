// @ts-check
import "@stryker-mutator/bun-runner";

const addressCheckMutateTarget = process.env["STRYKER_MUTATE_FILES"] === "src/lib/os-sandbox/address-check.ts";

/** @type {import("@stryker-mutator/core").PartialStrykerOptions} */
export default {
  packageManager: "npm",
  appendPlugins: ["@stryker-mutator/bun-runner"],
  plugins: ["@stryker-mutator/bun-runner"],
  testRunner: "bun",
  reporters: ["clear-text", "progress"],
  tsconfigFile: "tsconfig.json",
  mutate: process.env["STRYKER_MUTATE_FILES"]
    ? process.env["STRYKER_MUTATE_FILES"].split(",").map((p) => p.trim()).filter(Boolean)
    : ["src/**/*.ts", "!src/**/*.test.ts"],
  coverageAnalysis: "perTest",
  // gate-self.test.ts exercises the SonarJS lane; install it in each sandbox (ADR 0006).
  buildCommand: "bun run lint:sonarjs:install",
  ignoreStatic: true,
  concurrency: 4,
  bun: {
    timeout: 120_000,
    ...(addressCheckMutateTarget
      ? {
          testFiles: [
            "src/lib/os-sandbox/address-check.test.ts",
            "src/lib/os-sandbox/network-proxy-ssrf.test.ts",
          ],
        }
      : {}),
  },
  // PR runs mutate only changed src/ files; break is enforced on full src/ runs (main push).
  thresholds: { high: 90, low: 80, break: null },
};