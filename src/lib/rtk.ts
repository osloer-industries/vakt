import type {
  RtkRunProcessOptions,
  RtkRunProcessResult,
  RtkWrapOptions,
  RtkWrapResult,
} from "./schemas";
import { resolveCommandOnPath } from "./safe-exec";

function spawnArgv(argv: string[]): string[] {
  const [cmd, ...rest] = argv;
  if (cmd === undefined) {
    throw new Error("empty argv");
  }
  if (cmd.includes("/") || cmd.includes("\\")) {
    return argv;
  }
  const resolved = resolveCommandOnPath(cmd);
  if (!resolved) {
    throw new Error(`Executable not found in PATH: ${cmd}`);
  }
  return [resolved, ...rest];
}

async function runProcess(
  argv: string[],
  opts: RtkRunProcessOptions,
): Promise<RtkRunProcessResult> {
  const proc = Bun.spawn(spawnArgv(argv), {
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
  if (!resolveCommandOnPath("rtk")) {
    return false;
  }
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

  if (await isRtkAvailable()) {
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

/** Line deduplication when RTK is unavailable or compression fails. */
export function rtkLineDeduplication(text: string): string {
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

/** Compress text via RTK when installed; otherwise deduplicate lines. Non-zero RTK exit uses deduplication. */
export async function compressWithRtk(text: string): Promise<string> {
  if (!(await isRtkAvailable())) {
    return rtkLineDeduplication(text);
  }

  const { exitCode, stdout } = await runProcess(["rtk", "compress"], {
    stdin: text,
    timeoutMs: 30_000,
  });
  return exitCode === 0 ? stdout : rtkLineDeduplication(text);
}