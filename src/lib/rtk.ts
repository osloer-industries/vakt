import type { RtkWrapOptions, RtkWrapResult } from "./schemas";

async function runProcess(
  argv: string[],
  opts: { cwd?: string; env?: Record<string, string>; timeoutMs?: number; stdin?: string },
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  const proc = Bun.spawn(argv, {
    ...(opts.cwd === undefined ? {} : { cwd: opts.cwd }),
    ...(opts.env === undefined ? {} : { env: { ...process.env, ...opts.env } }),
    ...(opts.stdin === undefined ? {} : { stdin: new Blob([opts.stdin]) }),
    stdout: "pipe",
    stderr: "pipe",
  });

  const timeoutMs = opts.timeoutMs ?? 60_000;
  const timer = setTimeout(() => proc.kill(), timeoutMs);

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);

  return { stdout, stderr, exitCode };
}

/** Check if RTK is installed and available in PATH. */
export async function isRtkAvailable(): Promise<boolean> {
  const { exitCode } = await runProcess(["rtk", "--version"], { timeoutMs: 5_000 });
  return exitCode === 0;
}

/** Wrap a command with RTK for token compression (`rtk wrap -- <cmd> ...`). */
export async function rtkWrap(options: RtkWrapOptions): Promise<RtkWrapResult> {
  const { command, args = [], cwd, env, timeoutMs } = options;

  const runOpts = {
    ...(cwd === undefined ? {} : { cwd }),
    ...(env === undefined ? {} : { env }),
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };

  let useRtk = false;
  try {
    useRtk = await isRtkAvailable();
  } catch {
    useRtk = false;
  }
  if (useRtk) {
    const wrapped = await runProcess(["rtk", "wrap", "--", command, ...args], runOpts);
    const tokenSavings = parseTokenSavings(wrapped.stderr);
    return {
      ...wrapped,
      ...(tokenSavings === undefined ? {} : { tokenSavings }),
    };
  }

  return runProcess([command, ...args], runOpts);
}

function parseTokenSavings(stderr: string): number | undefined {
  const match = /\[rtk\] Saved (\d+) tokens/.exec(stderr);
  const digits = match?.[1];
  if (digits === undefined) return undefined;
  return Number.parseInt(digits, 10);
}

/** Run `rtk compress` on stdin text; throws when RTK is missing or compress fails. */
export async function compressViaRtkCli(text: string): Promise<string> {
  const { exitCode, stdout } = await runProcess(["rtk", "compress"], {
    stdin: text,
    timeoutMs: 30_000,
  });
  if (exitCode !== 0) {
    throw new Error("rtk compress exited with non-zero status");
  }
  return stdout;
}

/** Line-level deduplication fallback when RTK is unavailable. */
export function deduplicateRepeatedLines(text: string): string {
  const lines = text.split("\n");
  const result: string[] = [];
  let currentLine = "";
  let repeatCount = 0;

  for (const line of lines) {
    if (line === currentLine) {
      repeatCount++;
    } else {
      if (repeatCount > 1) {
        result.push(`[repeated ${repeatCount} times]`);
      }
      result.push(line);
      currentLine = line;
      repeatCount = 1;
    }
  }

  if (repeatCount > 1) {
    result.push(`[repeated ${repeatCount} times]`);
  }

  return result.join("\n");
}
