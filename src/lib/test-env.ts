/** Restore process.env after tests that mutate PATH or Snyk credentials. */

function pathEnvKey(): "Path" | "PATH" {
  return process.platform === "win32" ? "Path" : "PATH";
}

export function withEmptyPathAndNoSnykToken<T>(fn: () => T): T {
  const pathKey = pathEnvKey();
  const savedPath = process.env[pathKey];
  const savedToken = process.env["SNYK_TOKEN"];
  process.env[pathKey] = "";
  delete process.env["SNYK_TOKEN"];
  try {
    return fn();
  } finally {
    if (savedPath === undefined) delete process.env[pathKey];
    else process.env[pathKey] = savedPath;
    if (savedToken === undefined) delete process.env["SNYK_TOKEN"];
    else process.env["SNYK_TOKEN"] = savedToken;
  }
}

export function withPathAndSnykToken<T>(pathPrefix: string, token: string, fn: () => T): T {
  const pathKey = pathEnvKey();
  const savedPath = process.env[pathKey];
  const savedToken = process.env["SNYK_TOKEN"];
  const sep = process.platform === "win32" ? ";" : ":";
  process.env[pathKey] = `${pathPrefix}${sep}${savedPath ?? ""}`;
  process.env["SNYK_TOKEN"] = token;
  try {
    return fn();
  } finally {
    if (savedPath === undefined) delete process.env[pathKey];
    else process.env[pathKey] = savedPath;
    if (savedToken === undefined) delete process.env["SNYK_TOKEN"];
    else process.env["SNYK_TOKEN"] = savedToken;
  }
}