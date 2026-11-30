import type { McpConfig, AgentConfig } from "../lib/schemas";
import { requireStdioServer } from "../lib/stdio-server";
import { envRecord } from "../lib/type-guards";

export type ServerStatus = {
  status: "stopped" | "starting" | "running" | "crashed";
  pid?: number;
  restarts: number;
  lastStartedAt?: number;
};

export class ProcessManager {
  private statuses: Record<string, ServerStatus> = {};
  private procs: Record<string, ReturnType<typeof Bun.spawn>> = {};

  constructor(
    private readonly mcpConfig: McpConfig,
    private readonly _agentConfig: AgentConfig | Record<string, never>
  ) {
    for (const name of Object.keys(mcpConfig)) {
      this.statuses[name] = { status: "stopped", restarts: 0 };
    }
  }

  listStatuses(): Record<string, ServerStatus> {
    return { ...this.statuses };
  }

  start(name: string): void {
    const server = requireStdioServer(name, this.mcpConfig[name]);

    const prior = this.statuses[name] ?? { status: "stopped" as const, restarts: 0 };
    this.statuses[name] = { ...prior, status: "starting" };

    const proc = Bun.spawn([server.command, ...(server.args ?? [])], {
      stdin: "pipe", stdout: "pipe", stderr: "pipe",
      env: { ...envRecord(), ...server.env },
    });

    this.procs[name] = proc;
    this.statuses[name] = {
      status: "running",
      pid: proc.pid,
      restarts: prior.restarts,
      lastStartedAt: Date.now(),
    };

    // Auto-restart on unexpected exit
    void proc.exited.then((code) => {
      const status = this.statuses[name];
      if (code !== 0 && status?.status === "running") {
        this.statuses[name] = { ...status, status: "crashed", restarts: status.restarts + 1 };
        setTimeout(() => { this.start(name); }, 2_000);
      }
    });
  }

  stop(name: string): void {
    this.procs[name]?.kill();
    delete this.procs[name];
    const status = this.statuses[name];
    if (status) this.statuses[name] = { ...status, status: "stopped" };
  }

  restart(name: string): void {
    this.stop(name);
    this.start(name);
  }

  getProcess(name: string) { return this.procs[name] ?? null; }
}