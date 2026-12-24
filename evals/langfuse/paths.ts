import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_ROOT = dirname(fileURLToPath(import.meta.url));
export const EVALS_ROOT = join(PACKAGE_ROOT, "..");
export const REPO_ROOT = join(EVALS_ROOT, "..");
export const RESULTS_PATH = join(EVALS_ROOT, "out", "results.json");
export const BASELINE_PATH = join(EVALS_ROOT, "approved-baseline.json");