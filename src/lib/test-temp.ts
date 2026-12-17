/** Test-only helpers for secure temporary directories (CodeQL CWE-377). */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Create a private directory under the OS temp dir (mode 0o700 via mkdtemp). */
export function createTestTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

export function removeTestTempDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}