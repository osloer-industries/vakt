import { lookup } from "node:dns/promises";
import { connect, isIP, type Socket } from "node:net";
import { isLoopbackHost, parseHttpsOutboundUrl } from "../safe-url";
import { hostAllowedByList } from "./domain";
import {
  assertOutboundConnectHostAllowed,
  parseAllowedIpv4Octets,
  stripOptionalIpv6Brackets,
} from "./address-check";

/** Test-only DNS override so proxy integration tests never hit the public resolver. */
export type OutboundHostnameResolver = (hostname: string) => Promise<string>;

let outboundHostnameResolverOverride: OutboundHostnameResolver | undefined;

export function setOutboundHostnameResolverForTests(resolver: OutboundHostnameResolver | undefined): void {
  outboundHostnameResolverOverride = resolver;
}

const HOST_LABEL = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;

function assertHostnameShape(host: string): void {
  const unbracketed = stripOptionalIpv6Brackets(host);
  assertOutboundConnectHostAllowed(unbracketed);
  if (isIP(unbracketed)) {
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
  /** Present when the plan was built from a hostname — resolved again before connect. */
  sourceHostname?: string;
};

function ipv4ConnectHost(plan: OutboundTcpConnectPlan): string {
  return `${String(plan.a)}.${String(plan.b)}.${String(plan.c)}.${String(plan.d)}`;
}

function parseIpv4ConnectPlan(
  ip: string,
  port: number,
  sourceHostname?: string,
): OutboundTcpConnectPlan {
  const octets = parseAllowedIpv4Octets(ip);
  return {
    kind: "ipv4",
    a: octets.a,
    b: octets.b,
    c: octets.c,
    d: octets.d,
    port,
    ...(sourceHostname === undefined ? {} : { sourceHostname }),
  };
}

async function resolveHostnameToIp(hostname: string): Promise<string> {
  const address = outboundHostnameResolverOverride
    ? await outboundHostnameResolverOverride(hostname)
    : (await lookup(hostname, { verbatim: true, family: 4 })).address;
  const normalized = stripOptionalIpv6Brackets(address);
  if (isLoopbackHost(normalized) || isLoopbackHost(address)) {
    throw new Error("vakt: blocked outbound address");
  }
  assertOutboundConnectHostAllowed(normalized);
  if (isIP(normalized) !== 4 && isIP(address) !== 4) {
    throw new Error("vakt: allowlist proxy requires ipv4 dns result");
  }
  const ipv4 = isIP(normalized) === 4 ? normalized : address;
  parseIpv4ConnectPlan(ipv4, 1);
  return ipv4;
}

/**
 * Re-resolve hostnames immediately before opening the socket so DNS rebinding cannot
 * swap a public answer for a private address after the initial plan was built.
 */
export async function materializeOutboundTcpConnectPlan(
  plan: OutboundTcpConnectPlan,
): Promise<OutboundTcpConnectPlan> {
  if (!plan.sourceHostname) {
    return plan;
  }
  const address = await resolveHostnameToIp(plan.sourceHostname);
  return parseIpv4ConnectPlan(address, plan.port, plan.sourceHostname);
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
  if (isLoopbackHost(host) || isLoopbackHost(stripOptionalIpv6Brackets(host))) {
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

  const unbracketed = stripOptionalIpv6Brackets(host);
  const authority = isIP(unbracketed) === 6 ? `[${unbracketed}]` : unbracketed;
  const parsed = new URL(`http://${authority}:${String(rawPort)}/`);
  const normalizedHost = stripOptionalIpv6Brackets(parsed.hostname);

  assertHostnameShape(normalizedHost);

  if (isIP(normalizedHost) === 6) {
    throw new Error("vakt: blocked outbound IP");
  }
  if (isIP(normalizedHost) === 4) {
    return parseIpv4ConnectPlan(normalizedHost, rawPort);
  }
  try {
    return parseIpv4ConnectPlan(normalizedHost, rawPort);
  } catch (err) {
    if (!(err instanceof Error) || err.message !== "vakt: invalid ipv4") {
      throw err;
    }
  }

  const resolved = await resolveHostnameToIp(normalizedHost);
  return parseIpv4ConnectPlan(resolved, rawPort, normalizedHost);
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