import { connect, isIP, type Socket } from "node:net";
import { isLoopbackHost } from "../safe-url";
import { hostAllowedByList } from "./domain";

const HOST_LABEL = /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 10 || a === 127) return true;
  if (a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b !== undefined && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isBlockedIpv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::1") return true;
  if (lower.startsWith("fe80:")) return true;
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true;
  return false;
}

function isBlockedIpLiteral(ip: string): boolean {
  if (!isIP(ip)) return false;
  return isIP(ip) === 4 ? isBlockedIpv4(ip) : isBlockedIpv6(ip);
}

function assertHostnameShape(host: string): void {
  if (isIP(host)) {
    if (isBlockedIpLiteral(host)) {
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

export type ApprovedOutboundEndpoint = { host: string; port: number };

/**
 * Validate proxy egress against policy and hostname shape. Returns a normalized
 * endpoint that is safe to pass to `node:net.connect` (no user-controlled raw string).
 */
export function approvedOutboundEndpoint(
  rawHost: string,
  rawPort: number,
  allow: readonly string[],
  deny: readonly string[],
): ApprovedOutboundEndpoint {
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
  const endpointHost = parsed.hostname;
  const endpointPort = Number(parsed.port);
  assertHostnameShape(endpointHost);
  if (isBlockedIpLiteral(endpointHost) || isLoopbackHost(endpointHost)) {
    throw new Error("vakt: blocked outbound address");
  }
  return { host: endpointHost, port: endpointPort };
}

export function connectApprovedOutbound(
  endpoint: ApprovedOutboundEndpoint,
): Socket {
  return connect({ host: endpoint.host, port: endpoint.port });
}