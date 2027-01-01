import { createServer, type AddressInfo, type Socket } from "node:net";
import { proxyAllowlistedEgress, type NetworkDenyCallback } from "./network-proxy-handlers";

export type { NetworkDenyCallback };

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

function closeTcpServer(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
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

function handleProxyClient(
  client: Socket,
  opts: {
    allow: readonly string[];
    deny: readonly string[];
    onDeny?: NetworkDenyCallback;
  },
): void {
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

    void proxyAllowlistedEgress({
      client,
      header,
      isConnect: connect !== null,
      target,
      allow: opts.allow,
      deny: opts.deny,
      ...(opts.onDeny === undefined ? {} : { onDeny: opts.onDeny }),
    });
  };
  client.on("data", onData);
}

export function startAllowlistNetworkProxy(opts: {
  allow: readonly string[];
  deny: readonly string[];
  onDeny?: NetworkDenyCallback;
}): Promise<AllowlistNetworkProxy> {
  return new Promise((resolvePromise, reject) => {
    const server = createServer((client) => {
      handleProxyClient(client, opts);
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
        close: () => closeTcpServer(server),
      });
    });
  });
}