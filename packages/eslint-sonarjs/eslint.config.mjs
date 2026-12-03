// @ts-check
// SonarJS lane on TypeScript 6: eslint-plugin-sonarjs and @typescript-eslint/parser both require
// typescript <6.1.0. Every other rule runs in Oxlint (`.oxlintrc.json`). See docs/adr/0006.
import path from "node:path";
import { fileURLToPath } from "node:url";

import tsparser from "@typescript-eslint/parser";
import sonarjs from "eslint-plugin-sonarjs";

const repoRoot = path.resolve(fileURLToPath(new URL("../..", import.meta.url)));

/** @type {import("eslint").Linter.Config[]} */
export default [
  {
    // Only lint production source — test files excluded
    files: ["src/**/*.ts"],
    ignores: ["src/**/*.test.ts", "dist/**"],
    plugins: {
      sonarjs,
    },
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        project: "./tsconfig.json",
        tsconfigRootDir: repoRoot,
      },
    },
    rules: {
      // ── SonarCloud S3776: Cognitive Complexity ────────────────────────────
      // Matches the SonarCloud threshold; catches overly complex functions
      // before they reach CI.
      "sonarjs/cognitive-complexity": ["error", 15],

      // ── SonarCloud S1940: No negated condition as primary branch ─────────
      "sonarjs/no-inverted-boolean-check": "error",

      // ── SonarCloud S2201: Return values must be used ──────────────────────
      "sonarjs/no-ignored-return": "error",

      // ── SonarCloud S4144: No identical functions ──────────────────────────
      "sonarjs/no-identical-functions": "error",

      // ── SonarCloud S1126 — Return boolean expression directly ────────────
      "sonarjs/prefer-single-boolean-return": "error",

      // ── SonarCloud S1488 — Immediately returned variable ─────────────────
      "sonarjs/prefer-immediate-return": "error",

      // ── SonarCloud S1301: Prefer if over single-case switch ──────────────
      "sonarjs/no-small-switch": "error",

      // ── Bun compiled-binary safety (Oxlint has no no-restricted-syntax) ──
      // Double assertions are covered by Oxlint typescript/consistent-type-assertions ("never").
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[object.type='MetaProperty'][object.meta.name='import'][object.property.name='meta'][property.name='dir']",
          message:
            "import.meta.dir is '/$bunfs/root' in compiled Bun binaries. Use a static import for bundled assets.",
        },
        {
          selector:
            "MemberExpression[property.name='pathname'][object.type='NewExpression'][object.callee.name='URL'] > NewExpression > MemberExpression[object.type='MetaProperty'][object.meta.name='import'][object.property.name='meta'][property.name='url']",
          message:
            "new URL(..., import.meta.url).pathname resolves into /$bunfs in compiled Bun binaries. Use a static import for bundled assets or Bun.main for self-exec paths.",
        },
      ],
    },
  },
];
