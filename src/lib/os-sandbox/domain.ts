/** Strip optional `domain:` prefix from policy network entries. */
export function normalizeDomainPattern(pattern: string): string {
  const trimmed = pattern.trim();
  return trimmed.toLowerCase().startsWith("domain:")
    ? trimmed.slice("domain:".length)
    : trimmed;
}

/** Match a hostname against patterns: exact, `*.suffix`, or lone `*` (no subdomain dot form). */
export function hostMatchesDomainPattern(host: string, pattern: string): boolean {
  const canonical = host.toLowerCase().replace(/\.$/, "");
  const pat = normalizeDomainPattern(pattern).toLowerCase();
  if (pat === "*") return true;
  if (pat.startsWith("*.")) {
    const suffix = pat.slice(1);
    return canonical === pat.slice(2) || canonical.endsWith(suffix);
  }
  return canonical === pat;
}

export function hostAllowedByList(
  host: string,
  allow: readonly string[],
  deny: readonly string[],
): { allowed: boolean; matchedRule?: string } {
  for (const d of deny) {
    if (hostMatchesDomainPattern(host, d)) {
      return { allowed: false, matchedRule: `network.deny["${d}"]` };
    }
  }
  if (allow.length === 0) {
    return { allowed: false, matchedRule: "network.default-deny" };
  }
  for (const a of allow) {
    if (hostMatchesDomainPattern(host, a)) {
      return { allowed: true, matchedRule: `network.allow["${a}"]` };
    }
  }
  return { allowed: false, matchedRule: "network.default-deny" };
}