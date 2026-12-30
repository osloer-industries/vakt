import type { Socket } from "node:net";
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

function attachRemote(client: Socket, remote: Socket, header: string, isConnect: boolean): void {
  remote.on("connect", () => {
    if (isConnect) {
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
}

export async function proxyAllowlistedEgress(opts: {
  client: Socket;
  header: string;
  isConnect: boolean;
  target: { host: string; port: number };
  allow: readonly string[];
  deny: readonly string[];
  onDeny?: NetworkDenyCallback;
}): Promise<void> {
  let tcpPlan;
  try {
    tcpPlan = await buildOutboundTcpConnectPlan(opts.target.host, opts.target.port, opts.allow, opts.deny);
    tcpPlan = await materializeOutboundTcpConnectPlan(tcpPlan);
  } catch {
    deny(opts.client, opts.onDeny, {
      host: opts.target.host,
      port: opts.target.port,
      method: opts.isConnect ? "CONNECT" : "HTTP",
      rule: "network.default-deny",
    });
    return;
  }
  const remote = openOutboundTcpSocket(tcpPlan);
  attachRemote(opts.client, remote, opts.header, opts.isConnect);
}