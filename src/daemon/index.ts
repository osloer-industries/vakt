import { closeSync, openSync, unlinkSync, writeSync } from "node:fs";
import { loadMcpConfig, loadAgentConfig } from "../lib/config";
import { AuditStore } from "../lib/audit";
import { ProcessManager } from "./process-manager";
import { SOCKET_PATH, PID_PATH, parseDaemonCmd, type DaemonCmd, type DaemonResponse } from "./ipc";
import { isErrnoException, parseJsonUnknown } from "../lib/type-guards";

function unlinkIfPresent(path: string): void {
  try {
    unlinkSync(path);
  } catch (err) {
    if (!(isErrnoException(err) && err.code === "ENOENT")) {
      throw err;
    }
  }
}

function writePidFile(): void {
  unlinkIfPresent(PID_PATH);
  const fd = openSync(PID_PATH, "wx", 0o600);
  try {
    writeSync(fd, `${process.pid}\n`, undefined, "utf-8");
  } finally {
    closeSync(fd);
  }
}

function cleanupDaemonFiles(): void {
  unlinkIfPresent(PID_PATH);
  unlinkIfPresent(SOCKET_PATH);
}

export function runDaemon(): void {
  const mcpConfig   = loadMcpConfig();
  const agentConfig = loadAgentConfig();
  const store       = new AuditStore();
  store.init();
  const pm = new ProcessManager(mcpConfig, agentConfig);

  writePidFile();
  process.on("exit", cleanupDaemonFiles);
  process.on("SIGTERM", () => { cleanupDaemonFiles(); process.exit(0); });

  unlinkIfPresent(SOCKET_PATH);

  Bun.listen({
    unix: SOCKET_PATH,
    socket: {
      data(socket, data) {
        let response: DaemonResponse;
        try {
          const cmd = parseDaemonCmd(parseJsonUnknown(data.toString()));
          response = handle(cmd, pm, store);
        } catch (e) {
          response = { ok: false, error: String(e) };
        }
        socket.write(JSON.stringify(response));
      },
    },
  });

  console.log(`vakt daemon ready (pid ${process.pid}, socket ${SOCKET_PATH})`);
}

function handle(cmd: DaemonCmd, pm: ProcessManager, store: AuditStore): DaemonResponse {
  switch (cmd.type) {
    case "status":
      return { ok: true, data: { pid: process.pid, servers: pm.listStatuses() } };
    case "servers/list":
      return { ok: true, data: pm.listStatuses() };
    case "servers/restart":
      pm.restart(cmd.name);
      return { ok: true, data: { restarted: cmd.name } };
    case "audit/query":
      return {
        ok: true,
        data: store.query({
          ...(cmd.serverName === undefined ? {} : { serverName: cmd.serverName }),
          ...(cmd.limit === undefined ? {} : { limit: cmd.limit }),
        }),
      };
    default:
      return { ok: false, error: "Unknown command" };
  }
}