// @ts-check
import "@stryker-mutator/bun-runner";

/** @type {import("@stryker-mutator/core").PartialStrykerOptions} */
export default {
  packageManager: "npm",
  appendPlugins: ["@stryker-mutator/bun-runner"],
  plugins: ["@stryker-mutator/bun-runner"],
  testRunner: "bun",
  reporters: ["clear-text", "progress"],
  tsconfigFile: "tsconfig.json",
  mutate: ["src/**/*.ts", "!src/**/*.test.ts"],
  coverageAnalysis: "perTest",
  // gate-self.test.ts exercises the SonarJS lane; install it in each sandbox (ADR 0006).
  buildCommand: "bun run lint:sonarjs:install",
  ignoreStatic: true,
  concurrency: 4,
  buildCommand: "bun run lint:sonarjs:install",
  bun: {
    timeout: 120_000,
  },
  // PR runs mutate only changed src/ files; break is enforced on full src/ runs (main push).
  thresholds: { high: 90, low: 80, break: null },
};