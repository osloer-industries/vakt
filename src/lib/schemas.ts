import { z } from "zod";

function isPlainRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

// ── Platform ─────────────────────────────────────────────────────────────────

export const PLATFORMS = ["darwin", "linux", "win32"] as const;
export type PlatformKey = typeof PLATFORMS[number];

/** A record keyed by known OS platform names (at least one must be present). */
const PlatformStringMapSchema = z
  .object({
    darwin: z.string().optional(),
    linux: z.string().optional(),
    win32: z.string().optional(),
  })
  .refine((m) => Object.values(m).some(Boolean), {
    message: "At least one platform entry is required",
  });

/** Same as PlatformStringMapSchema but values are arrays of strings. */
const PlatformStringArrayMapSchema = z.object({
  darwin: z.array(z.string()).optional(),
  linux: z.array(z.string()).optional(),
  win32: z.array(z.string()).optional(),
});

// ── MCP servers ──────────────────────────────────────────────────────────────

export const StdioServerSchema = z.object({
  command: z.string(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  cwd: z.string().optional(),
  global: z.boolean().default(false),
});

export const HttpServerSchema = z.object({
  transport: z.literal("http"),
  url: z.url(),
  headers: z.record(z.string(), z.string()).optional(),
  global: z.boolean().default(false),
});

export const McpServerSchema = z.union([StdioServerSchema, HttpServerSchema]);

export const McpConfigSchema = z.preprocess(
  (input) => {
    if (isPlainRecord(input)) {
      return Object.fromEntries(
        Object.entries(input).filter(([k]) => !k.startsWith("_"))
      );
    }
    return input;
  },
  z.record(z.string(), McpServerSchema)
);

// ── Raw provider config files ─────────────────────────────────────────────────
// Schema for a single server entry as it appears in a provider's config file
// (before normalisation to McpServer). Fields are a superset of all known
// provider formats; unknown fields are passed through via looseObject.

export const RawProviderServerSchema = z.looseObject({
  // Stdio fields
  command: z.union([z.string(), z.array(z.string())]).optional(),
  args: z.array(z.string()).optional(),
  env: z.record(z.string(), z.string()).optional(),
  cwd: z.string().optional(),
  // HTTP fields — various provider conventions
  url: z.string().optional(),
  httpUrl: z.string().optional(),
  serverUrl: z.string().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  // Type discriminator used by some providers (e.g. "http", "local", "remote")
  type: z.string().optional(),
});


// ── Remote config ─────────────────────────────────────────────────────────────

export const RemoteConfigSchema = z.object({
  url: z.string(),
  token: z.string().optional(),
  autoSync: z.boolean().default(false),
});

export type RemoteConfigFields = z.infer<typeof RemoteConfigSchema>;

export type RemoteConfig = RemoteConfigFields & {
  pullBase: RemotePullBase;
};

/** Where remote policy artifacts are pulled from (parsed from remote.url). */
export type RemotePullBase =
  | { kind: "github"; slug: string }
  | { kind: "gitlab"; slug: string }
  | { kind: "https-tree"; baseUrl: URL }
  | { kind: "file-root"; rootPath: string };

/** Outbound HTTPS fetch plan (built from fixed origins or env-resolved bases). */
export type HttpsFetchTarget =
  | { kind: "github-raw"; slug: string; artifact: string }
  | { kind: "gitlab-raw"; slug: string; artifact: string }
  | { kind: "document"; url: URL };

/** Resolved remote policy artifact location (https fetch or local file). */
export type RemoteResourceTarget =
  | { kind: "https"; fetch: HttpsFetchTarget }
  | { kind: "file"; path: string };

// ── Skills registry config ────────────────────────────────────────────────────

export const SkillsRegistryConfigSchema = z.object({
  url: z.string(),
  token: z.string().optional(),
});

export type SkillsRegistryConfigFields = z.infer<typeof SkillsRegistryConfigSchema>;

export type SkillsRegistryConfig = SkillsRegistryConfigFields & {
  indexUrl: URL;
};

export const SkillsIndexEntrySchema = z.object({
  name: z.string(),
  url: z.string(),
  type: z.enum(["git", "archive"]).default("git"),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  version: z.string().optional(),
});

export const SkillsIndexSchema = z.object({
  version: z.literal("1"),
  skills: z.array(SkillsIndexEntrySchema),
});

export type SkillsIndexEntry = z.infer<typeof SkillsIndexEntrySchema>;

// ── Agent config ─────────────────────────────────────────────────────────────

export const RUNTIME_BACKENDS = [
  "local",
  "e2b",
  "docker",
  "os-sandbox",
  "coder",
  "daytona",
  "fly",
  "gvisor",
  "kata",
  "microsandbox",
] as const;

export const RuntimeBackendSchema = z.enum(RUNTIME_BACKENDS);
export type RuntimeBackend = z.infer<typeof RuntimeBackendSchema>;

/** Docker sandbox runtime settings (`runtime.docker` in config.json). */
export const DockerRuntimeConfigSchema = z.object({
  socket:  z.string().default("/var/run/docker.sock"),
  image:   z.string().default("node:20-slim"),
  memory:  z.string().optional(),
  cpus:    z.string().optional(),
  network: z.enum(["none", "bridge"]).default("none"),
  /** Drop all Linux capabilities (`CapDrop: ALL`). Set `false` to allow the image default cap set. */
  capDropAll: z.boolean().default(true),
  /** Apply `no-new-privileges` (`SecurityOpt`). Set `false` to allow privilege escalation via setuid. */
  noNewPrivileges: z.boolean().default(true),
  /** Mount the container root filesystem read-only; `/tmp` (and `/workspace` when no repo bind) use tmpfs. */
  readonlyRootfs: z.boolean().default(true),
  /** Run the container entrypoint/exec as a non-root user (`HostConfig.User`). */
  runAsNonRoot: z.boolean().default(true),
  /** UID:GID when `runAsNonRoot` is true (`node` images ship uid 1000). */
  user: z.string().default("1000:1000"),
  /** Maximum number of PIDs in the container; set `0` to omit `PidsLimit`. */
  pidsLimit: z.number().int().nonnegative().default(256),
  /** Seccomp profile: Docker `default` or `unconfined` (relaxes syscall filtering). */
  seccompProfile: z.enum(["default", "unconfined"]).default("default"),
  /** Bind-mount `/workspace` read-only (`:ro`) when a host `repo` path is provided. */
  workspaceReadOnly: z.boolean().default(false),
});
export type DockerRuntimeConfig = z.infer<typeof DockerRuntimeConfigSchema>;
export type DockerRuntimeConfigInput = z.input<typeof DockerRuntimeConfigSchema>;

export const AgentConfigSchema = z.object({
  paths: z.record(z.string(), z.string()).default({
    code: "~/Code",
    documents: "~/Documents",
    vault: "~/Documents/vault",
  }),
  providers: z.array(z.string()).default(["claude", "cursor"]),
  secretsBackend: z.enum(["auto", "keychain", "pass", "env"]).default("auto"),
  otel: z.object({
    endpoint: z.string().optional(),
    enabled:  z.boolean().default(true),
  }).optional(),
  runtime: z.object({
    default: RuntimeBackendSchema.default("local"),
    servers: z.record(z.string(), RuntimeBackendSchema).optional(),
    e2b: z.object({
      api_key:  z.string().optional(),
      template: z.string().optional(),
    }).optional(),
    docker: DockerRuntimeConfigSchema.optional(),
    coder: z.object({
      url: z.string().optional(),
      token: z.string().optional(),
      org: z.string().optional(),
      template: z.string().optional(),
      stop_after_session: z.boolean().optional(),
    }).optional(),
    daytona: z.object({
      api_url: z.string().optional(),
      api_key: z.string().optional(),
      image: z.string().optional(),
    }).optional(),
    fly: z.object({
      api_token: z.string().optional(),
      app: z.string().optional(),
      region: z.string().optional(),
    }).optional(),
    gvisor: z.object({
      backend: z.string().optional(),
      runtime_class: z.string().optional(),
      project: z.string().optional(),
    }).optional(),
    kata: z.object({
      kubeconfig: z.string().optional(),
      namespace: z.string().optional(),
      runtime_class: z.string().optional(),
    }).optional(),
    microsandbox: z.object({
      api_url: z.string().optional(),
      rootfs: z.string().optional(),
      cpus: z.number().optional(),
      mem_mb: z.number().optional(),
    }).optional(),
    osSandbox: z.object({
      /** Absolute path to bubblewrap (default: resolve `bwrap` from trusted PATH). */
      bwrap: z.string().optional(),
      /** macOS sandbox-exec binary (default: /usr/bin/sandbox-exec). */
      sandboxExec: z.string().default("/usr/bin/sandbox-exec"),
    }).optional(),
  }).optional(),
  remote: RemoteConfigSchema.optional(),
  skills: z.object({
    registry: SkillsRegistryConfigSchema.optional(),
  }).optional(),
  modelRouter: z.object({
    port: z.number().default(4000),
    backends: z.record(
      z.string(),
      z.object({
        url: z.string(),
        apiKey: z.string().optional(),
        maxCtx: z.number().optional(),
      }),
    ).optional(),
    rules: z.array(z.object({
      if: z.object({
        promptTokens: z.object({ gt: z.number() }).optional(),
        toolCount: z.object({ gt: z.number() }).optional(),
        hasCode: z.boolean().optional(),
        hasMath: z.boolean().optional(),
      }).optional(),
      use: z.union([z.string(), z.array(z.string())]),
    })).optional(),
  }).optional(),
});

// ── Provider registry ─────────────────────────────────────────────────────────

const PropertyMappingSchema = z
  .object({
    typeProperty: z.string().optional(),
    typeValue: z.string().optional(),
    urlProperty: z.string().optional(),
    headersProperty: z.string().optional(),
    commandProperty: z.string().optional(),
    argsProperty: z.string().optional(),
    envProperty: z.string().optional(),
  })
  .refine(
    (m) => m.typeValue === undefined || m.typeProperty !== undefined,
    { message: "typeValue requires typeProperty" }
  );

export const ProviderSchema = z
  .object({
    id: z.string(),
    displayName: z.string(),
    detectCommand: z.string(),
    documentationUrl: z.string().optional(),
    transports: z.array(z.enum(["stdio", "http"])),
    supportedPlatforms: z.array(z.enum(PLATFORMS)),
    /** File format of the provider's config file. */
    configFormat: z.enum(["json", "toml"]),
    /**
     * How MCP servers are stored in the config file.
     * "record" (default): keyed object { "server-name": { ... } }
     * "array": array of tables with an injected "name" field [{ name: "server-name", ... }]
     */
    serversFormat: z.enum(["record", "array"]).default("record"),
    /** How to write MCP config during sync. Defaults to "file". */
    syncMethod: z.enum(["file", "cli"]).default("file"),
    /** Primary config file path, keyed by platform. */
    configPath: PlatformStringMapSchema,
    /** Extra paths to scan during import only (e.g. alternate user config locations). */
    additionalImportPaths: PlatformStringArrayMapSchema.optional(),
    configStructure: z.object({
      serversPropertyName: z.string(),
      httpPropertyMapping: PropertyMappingSchema.optional(),
      stdioPropertyMapping: PropertyMappingSchema.optional(),
    }),
    skills: z.object({
      path: z.union([z.string(), PlatformStringMapSchema]),
      method: z.enum(["symlink", "native"]),
    }),
    /** Claude only: inject policy context via nested hooks in settings.json */
    policyHooks: z.literal(true).optional(),
    /**
     * Path to the provider's native permissions config file, keyed by platform.
     * When present and policy.tools is non-empty, vakt sync writes a managed
     * block to this file. Absent = no permissions-file target for this provider.
     */
    permissionsPath: PlatformStringMapSchema.optional(),
    /**
     * Format of the permissions config file.
     * "claude-settings" — ~/.claude/settings.json permissions.allow/deny arrays.
     */
    permissionsFormat: z.enum(["claude-settings"]).optional(),
  })
  .refine(
    (p) => p.syncMethod !== "cli" || p.configFormat === "json",
    { message: "syncMethod 'cli' is only valid with configFormat 'json'" }
  )
  .refine(
    (p) => (p.permissionsPath === undefined) === (p.permissionsFormat === undefined),
    { message: "permissionsPath and permissionsFormat must both be set or both be absent" }
  );

export const ProvidersSchema = z.record(z.string(), ProviderSchema);

export type StdioServer = z.infer<typeof StdioServerSchema>;
export type HttpServer = z.infer<typeof HttpServerSchema>;
export type McpServer = z.infer<typeof McpServerSchema>;
export type McpConfig = z.infer<typeof McpConfigSchema>;
type AgentConfigParsed = z.infer<typeof AgentConfigSchema>;

export type AgentConfig = Omit<AgentConfigParsed, "remote" | "skills"> & {
  remote?: RemoteConfig;
  skills?: {
    registry?: SkillsRegistryConfig;
  };
};
export type ModelRouter = z.infer<typeof AgentConfigSchema>["modelRouter"];
export type Provider = z.infer<typeof ProviderSchema>;
export type Providers = z.infer<typeof ProvidersSchema>;

// ── Policy ───────────────────────────────────────────────────────────────────

export type PolicyResult = "allow" | "deny" | "ask";

/**
 * Canonical list of Claude Code built-in tool names.
 * Source: https://code.claude.com/docs/en/permissions#permission-rule-syntax
 * Verified: 2026-03-17
 *
 * Run `bun run check:tool-enum` to detect drift against the live docs.
 */
export const KNOWN_TOOLS = [
  "Agent",
  "Bash",
  "Edit",
  "Glob",
  "Grep",
  "LS",
  "NotebookEdit",
  "NotebookRead",
  "Read",
  "TodoRead",
  "TodoWrite",
  "WebFetch",
  "WebSearch",
  "Write",
] as const;


/**
 * A permission rule entry in the format `ToolName` or `ToolName(specifier)`.
 *
 * Known tools are validated against KNOWN_TOOLS; unknown tools (new Claude Code
 * releases) pass through as `{ tool: string; specifier?: string }` with a
 * warning emitted at sync time rather than a hard parse error.
 *
 * Specifier format is tool-specific per the Claude Code docs:
 *   Bash       — command glob, e.g. `git *`
 *   Read/Edit/Write — gitignore-style path, e.g. `~/.env`, `/src/**`
 *   WebFetch   — domain prefix, e.g. `domain:github.com`
 *   Agent      — subagent name, e.g. `Explore`
 *
 * MCP tool rules (`mcp__*`) belong in `policy.servers`, not `policy.tools`.
 */
const TOOL_PERMISSION_RE = /^([A-Z][A-Za-z0-9]*)(?:\((.+)\))?$/;

export const ToolPermissionSchema = z
  .string()
  .refine(
    (s) => TOOL_PERMISSION_RE.test(s),
    { message: 'Must be "ToolName" or "ToolName(specifier)" — e.g. "Bash(git *)" or "Read(~/.env)"' }
  )
  .refine(
    (s) => !s.toLowerCase().startsWith("mcp__"),
    { message: 'MCP tool rules (mcp__*) belong in policy.servers, not policy.tools' }
  )
  .transform((s): ToolPermission => {
    const m = TOOL_PERMISSION_RE.exec(s);
    if (m === null) return { tool: s };
    const tool = m[1] ?? s;
    const specifier = m[2];
    return specifier === undefined ? { tool } : { tool, specifier };
  });

export type ToolPermission = { tool: string; specifier?: string };

const SandboxFsRulesSchema = z.object({
  allow: z.array(z.string()).optional(),
  deny: z.array(z.string()).optional(),
});

const SandboxNetworkRulesSchema = z.object({
  allow: z.array(z.string()).optional(),
  deny: z.array(z.string()).optional(),
});

export const SandboxRulesSchema = z.object({
  read: SandboxFsRulesSchema.optional(),
  write: SandboxFsRulesSchema.optional(),
  network: SandboxNetworkRulesSchema.optional(),
});

export type SandboxRules = z.infer<typeof SandboxRulesSchema>;

export const PolicyServerRulesSchema = z.object({
  tools: z.object({
    allow: z.array(z.string()).optional(),
    deny:  z.array(z.string()).optional(),
  }).optional(),
  paths: z.object({
    allow: z.array(z.string()).optional(),
    deny:  z.array(z.string()).optional(),
  }).optional(),
  /** OS-level stdio sandbox filesystem and network allowlists (runtime `os-sandbox`). */
  sandbox: SandboxRulesSchema.optional(),
});

export const PolicySchema = z.object({
  version:        z.literal("1"),
  default:        z.enum(["allow", "deny", "ask"]),
  /** Defaults merged before per-server `servers.*.sandbox` rules. */
  sandboxDefaults: SandboxRulesSchema.optional(),
  registryPolicy: z.enum(["allow-unverified", "warn-unverified", "registry-only"])
    .default("allow-unverified"),
  servers: z.record(z.string(), PolicyServerRulesSchema).optional(),
  /**
   * Top-level tool permissions written to provider-specific permission files
   * during `vakt sync` (e.g. ~/.claude/settings.json for Claude Code).
   * Providers without a native permissions config receive a sync-time notice.
   */
  tools: z.object({
    allow: z.array(ToolPermissionSchema).optional(),
    deny:  z.array(ToolPermissionSchema).optional(),
  }).optional(),
  skills: z.object({
    /**
     * Unscoped skills (no `allowed-tools`) become gate errors instead of warnings.
     */
    scopeRequired: z.boolean().default(false),
    /**
     * When false, unscoped skills are silently allowed (no warning or error).
     * Useful when installing third-party skills that intentionally omit allowed-tools.
     * Default: true (unscoped skills produce a warning).
     */
    warnUnscoped: z.boolean().default(true),
    /**
     * Skills with static hazard findings (curl-pipe-sh, eval-exec, etc.)
     * become gate errors instead of warnings.
     */
    blockOnHazards: z.boolean().default(false),
  }).optional(),
  _meta: z.object({
    lockedKeys: z.array(z.string()).optional(),
  }).optional(),
});

export type PolicyServerRules = z.infer<typeof PolicyServerRulesSchema>;
export type Policy = z.infer<typeof PolicySchema>;

// ── MCP registry API ──────────────────────────────────────────────────────────

const RegistryPackageSchema = z.object({
  registryType: z.enum(["npm", "oci"]),
  identifier: z.string(),
  version: z.string().optional(),
  runtimeHint: z.string().optional(),
  runtimeArguments: z.array(z.object({ value: z.string() })).optional(),
  packageArguments: z.array(z.object({ value: z.string() })).optional(),
  environmentVariables: z
    .array(z.object({ name: z.string(), isSecret: z.boolean().optional(), isRequired: z.boolean().optional() }))
    .optional(),
});

export const RegistryEntrySchema = z.object({
  server: z.object({
    name: z.string(),
    description: z.string().optional(),
    version: z.string().optional(),
    packages: z.array(RegistryPackageSchema).optional(),
    remotes: z.array(z.object({ type: z.string(), url: z.string() })).optional(),
  }),
});

export const RegistrySearchResponseSchema = z.object({
  servers: z.array(RegistryEntrySchema).optional(),
});

export type RegistryEntry = z.infer<typeof RegistryEntrySchema>;

// ── Audit store rows ──────────────────────────────────────────────────────────

export const ToolCallRowSchema = z.object({
  id: z.number(),
  session_id: z.string().nullable(),
  server_name: z.string(),
  tool_name: z.string(),
  runtime: z.string().nullable(),
  provider: z.string().nullable(),
  policy_result: z.string().nullable(),
  policy_rule: z.string().nullable(),
  started_at: z.number(),
  ended_at: z.number().nullable(),
  duration_ms: z.number().nullable(),
  response_ok: z.number().nullable(),
  error_code: z.string().nullable(),
});

export const SyncEventRowSchema = z.object({
  id: z.number(),
  synced_at: z.number(),
  providers: z.string(),
  servers: z.string(),
  dry_run: z.number(),
});

export const SandboxViolationRowSchema = z.object({
  id: z.number(),
  session_id: z.string().nullable(),
  server_name: z.string(),
  kind: z.string(),
  detail: z.string(),
  policy_rule: z.string().nullable(),
  recorded_at: z.number(),
});

export const SandboxSessionRowSchema = z.object({
  id: z.string(),
  provider: z.string(),
  container_id: z.string(),
  image: z.string().nullable(),
  repo: z.string().nullable(),
  name: z.string().nullable(),
  status: z.string(),
  created_at: z.number(),
  closed_at: z.number().nullable(),
});

export const RoutingEventRowSchema = z.object({
  id: z.number(),
  routed_at: z.number(),
  backend: z.string(),
  prompt_tokens: z.number(),
  tool_count: z.number(),
  has_code: z.number(),
  has_math: z.number(),
  matched_rule: z.number().nullable(),
  latency_ms: z.number().nullable(),
});

export type ToolCallRow = z.infer<typeof ToolCallRowSchema>;
export type SyncEventRow = z.infer<typeof SyncEventRowSchema>;
export type SandboxViolationRow = z.infer<typeof SandboxViolationRowSchema>;
export type SandboxSessionRow = z.infer<typeof SandboxSessionRowSchema>;
export type RoutingEventRow = z.infer<typeof RoutingEventRowSchema>;

// ── Daemon IPC ────────────────────────────────────────────────────────────────

export const DaemonCmdSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("status") }),
  z.object({ type: z.literal("servers/list") }),
  z.object({ type: z.literal("servers/restart"), name: z.string() }),
  z.object({
    type: z.literal("audit/query"),
    serverName: z.string().optional(),
    limit: z.number().optional(),
  }),
]);

export const DaemonResponseSchema = z.union([
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string() }),
]);

export type DaemonCmd = z.infer<typeof DaemonCmdSchema>;
export type DaemonResponse = z.infer<typeof DaemonResponseSchema>;

export const DaemonStatusDataSchema = z.object({
  pid: z.number(),
  servers: z.record(
    z.string(),
    z.object({
      status: z.string(),
      pid: z.number().optional(),
      restarts: z.number().optional(),
    }),
  ),
});

// ── Claude policy hooks (settings.json) ─────────────────────────────────────

export const PolicyHookResultActionSchema = z.enum([
  "created",
  "updated",
  "removed",
  "skipped",
  "dry-run",
]);

export type PolicyHookResultAction = z.infer<typeof PolicyHookResultActionSchema>;

export interface PolicyHookResult {
  written: boolean;
  path: string;
  action: PolicyHookResultAction;
}

export const ClaudeCommandHookHandlerSchema = z.object({
  type: z.literal("command"),
  command: z.string(),
});

export const ClaudeHookMatcherGroupSchema = z.object({
  matcher: z.string().optional(),
  hooks: z.array(ClaudeCommandHookHandlerSchema),
});

export const ClaudeSettingsHooksSchema = z.record(z.string(), z.array(ClaudeHookMatcherGroupSchema));

/** Subset of ~/.claude/settings.json validated before vakt merges policy hooks. */
export const ClaudeSettingsForPolicyHooksSchema = z
  .object({
    hooks: ClaudeSettingsHooksSchema.optional(),
  })
  .passthrough();

export type ClaudeSettingsForPolicyHooks = z.infer<typeof ClaudeSettingsForPolicyHooksSchema>;

export const DoctorCommandOptionsSchema = z.object({
  strict: z.boolean().optional(),
});

export type DoctorCommandOptions = z.infer<typeof DoctorCommandOptionsSchema>;

// ── JSON-RPC (stdio MCP transport) ────────────────────────────────────────────

export const JsonRpcFrameSchema = z.object({
  jsonrpc: z.literal("2.0"),
  id: z.unknown().optional(),
  method: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  result: z.unknown().optional(),
  error: z.unknown().optional(),
});

export type JsonRpcFrame = z.infer<typeof JsonRpcFrameSchema>;

// ── Restricted outbound destination fixture (SSRF regression sharing) ───────────

export const RestrictedOutboundDestinationCaseSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  canonical: z.string().min(1),
  encoding: z.string().min(1),
  address: z.string().min(1),
  expectBlocked: z.boolean(),
});

export const RestrictedOutboundIpv4FamilySchema = z.object({
  idBase: z.string().min(1),
  category: z.string().min(1),
  octets: z.tuple([
    z.number().int().min(0).max(255),
    z.number().int().min(0).max(255),
    z.number().int().min(0).max(255),
    z.number().int().min(0).max(255),
  ]),
  expectBlocked: z.boolean(),
});

export const RestrictedOutboundIpv6LiteralSchema = z.object({
  id: z.string().min(1),
  category: z.string().min(1),
  address: z.string().min(1),
  expectBlocked: z.boolean(),
});

/** Compact on-disk fixture; expand with `expandRestrictedOutboundDestinationsSource`. */
export const RestrictedOutboundDestinationsSourceSchema = z.object({
  version: z.literal(1),
  description: z.string().optional(),
  ipv4Families: z.array(RestrictedOutboundIpv4FamilySchema),
  ipv6Literals: z.array(RestrictedOutboundIpv6LiteralSchema),
  staticCases: z.array(RestrictedOutboundDestinationCaseSchema),
});

export const RestrictedOutboundDestinationsFixtureSchema = z.object({
  version: z.literal(1),
  description: z.string().optional(),
  cases: z.array(RestrictedOutboundDestinationCaseSchema).min(1),
});

export type RestrictedOutboundDestinationCase = z.infer<typeof RestrictedOutboundDestinationCaseSchema>;
export type RestrictedOutboundIpv4Family = z.infer<typeof RestrictedOutboundIpv4FamilySchema>;
export type RestrictedOutboundDestinationsSource = z.infer<
  typeof RestrictedOutboundDestinationsSourceSchema
>;
export type RestrictedOutboundDestinationsFixture = z.infer<
  typeof RestrictedOutboundDestinationsFixtureSchema
>;

// ── NPM attestations (verify) ─────────────────────────────────────────────────

export const NpmAttestationsResponseSchema = z.object({
  attestations: z
    .array(
      z.object({
        predicateType: z.string().optional(),
        bundleMediaType: z.string().optional(),
      }),
    )
    .optional(),
});
