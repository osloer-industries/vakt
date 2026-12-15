import { assertSafePath } from "./safe-input";

/** Read a bounded local artifact after path validation. */
export async function readLocalRemoteArtifact(path: string): Promise<string | null> {
  assertSafePath(path);
  const file = Bun.file(path);
  if (!(await file.exists())) {
    return null;
  }
  return file.text();
}