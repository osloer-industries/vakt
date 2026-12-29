import { lookup } from "node:dns/promises";
import { connect, isIP, type Socket } from "node:net";
import { isLoopbackHost, parseHttpsOutboundUrl } from "../safe-url";
import { hostAllowedByList } from "./domain";

/** Test-only DNS override so proxy integration tests never hit the public resolver. */
export type OutboundHostnameResolver = (hostname: string) => Promise<string>;

let outboundHostnameResolverOverride: OutboundHostnameResolver | undefined;

export function setOutboundHostnameResolverForTests(resolver: OutboundHostnameResolver | undefined): void {
  outboundHostnameResolverOverride = resolver;
}

const HOST_LABEL = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function octet(n: string): number {
  const value = Number(n);
  if (!Number.isInteger(value) || value < 0 || value > 255) {
    throw new Error("vakt: invalid ipv4 octet");
  }
  return value;
}

function isBlockedIpv4(a: number, b: number, _c: number, _d: number): boolean {
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isBlockedIpv6Literal(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::1") return true;
  if (lower.startsWith("fe80:")) return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
  return false;
}

function assertHostnameShape(host: string): void {
  if (isIP(host)) {
    if (isIP(host) === 4) {
      parseIpv4ConnectPlan(host, 1);
      return;
    }
    if (isBlockedIpv6Literal(host)) {
      throw new Error("vakt: blocked outbound IP");
    }
    return;
  }
  if (host.length > 253 || host.endsWith(".")) {
    throw new Error("vakt: invalid hostname");
  }
  const labels = host.split(".");
  for (const label of labels) {
    if (!HOST_LABEL.test(label)) {
      throw new Error("vakt: invalid hostname");
    }
  }
}

export type OutboundTcpConnectPlan = {
  kind: "ipv4";
  a: number;
  b: number;
  c: number;
  d: number;
  port: number;
};

function ipv4ConnectHost(plan: OutboundTcpConnectPlan): string {
  return `${String(plan.a)}.${String(plan.b)}.${String(plan.c)}.${String(plan.d)}`;
}

function parseIpv4ConnectPlan(ip: string, port: number): OutboundTcpConnectPlan {
  const m = IPV4_RE.exec(ip);
  if (!m) {
    throw new Error("vakt: invalid ipv4");
  }
  const a = octet(m[1] ?? "");
  const b = octet(m[2] ?? "");
  const c = octet(m[3] ?? "");
  const d = octet(m[4] ?? "");
  if (isBlockedIpv4(a, b, c, d)) {
    throw new Error("vakt: blocked outbound IP");
  }
  return { kind: "ipv4", a, b, c, d, port };
}

async function resolveHostnameToIp(hostname: string): Promise<string> {
  const address = outboundHostnameResolverOverride
    ? await outboundHostnameResolverOverride(hostname)
    : (await lookup(hostname, { verbatim: true, family: 4 })).address;
  if (isLoopbackHost(address) || isBlockedIpv6Literal(address)) {
    throw new Error("vakt: blocked outbound address");
  }
  if (isIP(address) !== 4) {
    throw new Error("vakt: allowlist proxy requires ipv4 dns result");
  }
  parseIpv4ConnectPlan(address, 1);
  return address;
}

/**
 * Build a TCP connect plan from proxy egress input. Policy, hostname shape, and
 * DNS resolution run before any socket is opened.
 */
export async function buildOutboundTcpConnectPlan(
  rawHost: string,
  rawPort: number,
  allow: readonly string[],
  deny: readonly string[],
): Promise<OutboundTcpConnectPlan> {
  const host = rawHost.trim().toLowerCase();
  if (isLoopbackHost(host)) {
    throw new Error("vakt: loopback egress blocked");
  }
  assertHostnameShape(host);
  const verdict = hostAllowedByList(host, allow, deny);
  if (!verdict.allowed) {
    throw new Error("vakt: host not on network allowlist");
  }
  if (!Number.isInteger(rawPort) || rawPort < 1 || rawPort > 65535) {
    throw new Error("vakt: invalid port");
  }

  const authority = isIP(host) ? `[${host}]` : host;
  const parsed = new URL(`http://${authority}:${String(rawPort)}/`);
  const normalizedHost = parsed.hostname;
  assertHostnameShape(normalizedHost);

  if (isIP(normalizedHost) === 4) {
    return parseIpv4ConnectPlan(normalizedHost, rawPort);
  }
  if (isIP(normalizedHost) === 6) {
    throw new Error("vakt: ipv6 egress not supported in allowlist proxy");
  }

  const resolved = await resolveHostnameToIp(normalizedHost);
  if (isIP(resolved) !== 4) {
    throw new Error("vakt: allowlist proxy requires ipv4 resolution");
  }
  return parseIpv4ConnectPlan(resolved, rawPort);
}

function ipv4TlsOrigin(plan: OutboundTcpConnectPlan): URL {
  const origin = `https://${ipv4ConnectHost(plan)}:${String(plan.port)}/`;
  return parseHttpsOutboundUrl(origin);
}

export function openOutboundTcpSocket(plan: OutboundTcpConnectPlan): Socket {
  const origin = ipv4TlsOrigin(plan);
  const port = origin.port ? Number(origin.port) : 443;
  return connect({ host: origin.hostname, port });
}