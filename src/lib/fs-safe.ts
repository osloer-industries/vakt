import { readdirSync, readFileSync, type Dirent } from "node:fs";
import { isErrnoException } from "./type-guards";

export function readUtf8FileOrSkip(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch (err) {
    if (
      isErrnoException(err)
      && (err.code === "ENOENT" || err.code === "ENOTDIR" || err.code === "EISDIR")
    ) {
      return undefined;
    }
    throw err;
  }
}

export function readdirOrEmpty(path: string): Dirent[] {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch (err) {
    if (isErrnoException(err) && err.code === "ENOENT") return [];
    throw err;
  }
}