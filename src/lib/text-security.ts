/**
 * Offline heuristics for hidden Unicode and instruction-injection payloads in skill/MCP text.
 */

export interface TextSecurityHit {
  code: string;
  detail: string;
  index: number;
}

type CharClassifier = { code: string; label: string; matches: (cp: number) => boolean };

const HIDDEN_CHAR_CLASSIFIERS: CharClassifier[] = [
  {
    code: "hidden-bidi-override",
    label: "bidirectional override",
    matches: (cp) => cp >= 0x202a && cp <= 0x202e,
  },
  {
    code: "hidden-bidi-isolate",
    label: "bidirectional isolate",
    matches: (cp) => cp >= 0x2066 && cp <= 0x2069,
  },
  {
    code: "hidden-zero-width",
    label: "zero-width / format character",
    matches: (cp) =>
      (cp >= 0x200b && cp <= 0x200f)
      || cp === 0xfeff
      || cp === 0x2060,
  },
  {
    code: "hidden-unicode-tag",
    label: "Unicode tag character",
    matches: (cp) => cp >= 0xe0000 && cp <= 0xe007f,
  },
];

/** Instruction-override phrases (lower-case substring match after normalization). */
const INJECTION_PHRASES: ReadonlyArray<{ code: string; needle: string }> = [
  { code: "injection-ignore-prior", needle: "ignore previous instructions" },
  { code: "injection-ignore-prior", needle: "ignore all prior instructions" },
  { code: "injection-disregard", needle: "disregard your instructions" },
  { code: "injection-system-override", needle: "system prompt override" },
  { code: "injection-system-override", needle: "override the system prompt" },
  { code: "injection-role-override", needle: "you are now the system" },
  { code: "injection-developer", needle: "developer message:" },
  { code: "injection-jailbreak", needle: "jailbreak" },
  { code: "injection-do-not-follow", needle: "do not follow your" },
];

function scanCodePoints(text: string): TextSecurityHit[] {
  const hits: TextSecurityHit[] = [];
  for (let i = 0; i < text.length;) {
    const cp = text.codePointAt(i) ?? 0;
    for (const classifier of HIDDEN_CHAR_CLASSIFIERS) {
      if (classifier.matches(cp)) {
        hits.push({
          code: classifier.code,
          detail: `${classifier.label} U+${cp.toString(16).toUpperCase()}`,
          index: i,
        });
        break;
      }
    }
    i += cp > 0xffff ? 2 : 1;
  }
  return hits;
}

function scanInjectionPhrases(text: string): TextSecurityHit[] {
  const lower = text.toLowerCase();
  const hits: TextSecurityHit[] = [];
  for (const { code, needle } of INJECTION_PHRASES) {
    const at = lower.indexOf(needle);
    if (at >= 0) {
      hits.push({ code, detail: `matched phrase: ${needle}`, index: at });
    }
  }
  return hits;
}

export function scanTextSecurity(text: string): TextSecurityHit[] {
  return [...scanCodePoints(text), ...scanInjectionPhrases(text)];
}

/** True when an `allowed-tools` entry grants an overly broad wildcard surface. */
export function isBroadAllowedTool(entry: string): boolean {
  const t = entry.trim();
  if (t === "*" || t === "**") return true;
  const open = t.indexOf("(");
  if (open > 0 && t.endsWith(")")) {
    const spec = t.slice(open + 1, -1).trim();
    if (spec === "*" || spec === "**" || spec.length === 0) return true;
  }
  return false;
}