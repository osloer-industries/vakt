import { createServer, type Socket } from "node:net";
import type { AddressInfo } from "node:net";
import {
  buildOutboundTcpConnectPlan,
  materializeOutboundTcpConnectPlan,
  openOutboundTcpSocket,
} from "./outbound-tcp";

export type NetworkDenyCallback = (detail: {
  host: string;
  port: number;
  method: string;
  rule?: string;
}) => void;

export interface AllowlistNetworkProxy {
  port: number;
  close(): Promise<void>;
}

function listenAddressInfo(
  addr: ReturnType<ReturnType<typeof createServer>["address"]>,
): AddressInfo | null {
  if (addr === null || typeof addr === "string") return null;
  return addr;
}

function parseConnectTarget(line: string): { host: string; port: number } | null {
  const bracketed = /^CONNECT \[([^\]]+)\]:(\d+)/i.exec(line);
  if (bracketed?.[1] && bracketed[2]) {
    const port = Number(bracketed[2]);
    if (Number.isFinite(port)) {
      return { host: bracketed[1], port };
    }
  }
  const plain = /^CONNECT ([^:\s]+):(\d+)/i.exec(line);
  if (!plain) return null;
  const host = plain[1];
  const port = Number(plain[2]);
  if (!host || !Number.isFinite(port)) return null;
  return { host, port };
}

function defaultPortForProtocol(protocol: string): number {
  return protocol === "https:" ? 443 : 80;
}

function parseHttpUrlTarget(line: string): { host: string; port: number } | null {
  const m = /^(?:GET|HEAD|POST|PUT|DELETE|PATCH|OPTIONS) (https?:\/\/[^/\s]+)/i.exec(line);
  if (!m?.[1]) return null;
  try {
    const url = new URL(m[1]);
    const host = url.hostname;
    const port = url.port ? Number(url.port) : defaultPortForProtocol(url.protocol);
    if (!host || !Number.isFinite(port)) return null;
    return { host, port };
  } catch {
    return null;
  }
}

function pipeSockets(a: Socket, b: Socket): void {
  a.on("data", (chunk) => { if (!b.destroyed) b.write(chunk); });
  b.on("data", (chunk) => { if (!a.destroyed) a.write(chunk); });
  a.on("error", () => { b.destroy(); });
  b.on("error", () => { a.destroy(); });
  a.on("close", () => { b.end(); });
  b.on("close", () => { a.end(); });
}

function deny(client: Socket, onDeny: NetworkDenyCallback | undefined, detail: {
  host: string;
  port: number;
  method: string;
  rule?: string;
}): void {
  onDeny?.(detail);
  client.end("HTTP/1.1 403 vakt network denied\r\nConnection: close\r\n\r\n");
}

export function startAllowlistNetworkProxy(opts: {
  allow: readonly string[];
  deny: readonly string[];
  onDeny?: NetworkDenyCallback;
}): Promise<AllowlistNetworkProxy> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((client) => {
      let header = "";
      const onData = (chunk: Buffer) => {
        header += chunk.toString("utf-8");
        if (!header.includes("\r\n\r\n") && header.length < 16_384) return;
        client.off("data", onData);

        const firstLine = header.split("\r\n")[0] ?? "";
        const connect = parseConnectTarget(firstLine);
        const http = connect ? null : parseHttpUrlTarget(firstLine);
        const target = connect ?? http;
        if (!target) {
          client.end("HTTP/1.1 400 Bad Request\r\n\r\n");
          return;
        }

        void (async () => {
          let tcpPlan;
          try {
            tcpPlan = await buildOutboundTcpConnectPlan(target.host, target.port, opts.allow, opts.deny);
            tcpPlan = await materializeOutboundTcpConnectPlan(tcpPlan);
          } catch {
            deny(client, opts.onDeny, {
              host: target.host,
              port: target.port,
              method: connect ? "CONNECT" : "HTTP",
              rule: "network.default-deny",
            });
            return;
          }

          const remote = openOutboundTcpSocket(tcpPlan);
          remote.on("connect", () => {
            if (connect) {
              client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
              const bodyStart = header.indexOf("\r\n\r\n") + 4;
              const rest = header.slice(bodyStart);
              if (rest.length > 0) remote.write(rest);
            } else {
              remote.write(header);
            }
            pipeSockets(client, remote);
          });
          remote.on("error", () => {
            client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
          });
        })();
      };
      client.on("data", onData);
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const info = listenAddressInfo(server.address());
      if (!info) {
        reject(new Error("vakt: failed to bind network allowlist proxy"));
        return;
      }
      const port = info.port;
      resolvePromise({
        port,
        close: () => new Promise((res, rej) => {
          server.close((err) => (err ? rej(err) : res()));
        }),
      });
    });
  });
}