#!/usr/bin/env tsx
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { LangfuseClient } from "@langfuse/client";
import { EVALS_ROOT } from "./paths";
import { datasetInput, datasetMetadata, type SyncCaseRow } from "./sync-helpers";

const POLICY_DATASET = "vakt-policy-corpus";
const ROUTER_DATASET = "vakt-router-cases";

function loadJsonl(relativeDir: string): SyncCaseRow[] {
  const dir = join(EVALS_ROOT, relativeDir);
  const out: SyncCaseRow[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".jsonl")).sort()) {
    for (const line of readFileSync(join(dir, file), "utf-8").split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      out.push(JSON.parse(trimmed) as SyncCaseRow);
    }
  }
  return out;
}

function baseUrl(): string {
  return process.env.LANGFUSE_BASE_URL ?? "https://cloud.langfuse.com";
}

async function ensureDataset(client: LangfuseClient, name: string): Promise<void> {
  try {
    await client.api.datasets.create({ name });
  } catch {
    // dataset may already exist
  }
}

async function listDatasetItems(
  client: LangfuseClient,
  datasetName: string,
): Promise<Map<string, string>> {
  const byCaseId = new Map<string, string>();
  let page = 1;
  for (;;) {
    const response = await client.api.datasetItems.list({
      datasetName,
      page,
      limit: 100,
    });
    for (const item of response.data) {
      const metadata = item.metadata as { case_id?: unknown } | null;
      if (typeof metadata?.case_id === "string") {
        byCaseId.set(metadata.case_id, item.id);
      }
    }
    if (page >= response.meta.totalPages) break;
    page += 1;
  }
  return byCaseId;
}

async function upsertCase(
  client: LangfuseClient,
  datasetName: string,
  row: SyncCaseRow,
  existingId: string | undefined,
): Promise<void> {
  const metadata = datasetMetadata(row);
  const input = datasetInput(row);
  if (existingId) {
    await client.api.datasetItems.delete(existingId);
  }
  await client.api.datasetItems.create({
    datasetName,
    input,
    expectedOutput: row.expected,
    metadata,
  });
}

async function syncDataset(
  client: LangfuseClient,
  datasetName: string,
  cases: SyncCaseRow[],
): Promise<void> {
  await ensureDataset(client, datasetName);
  const existing = await listDatasetItems(client, datasetName);
  for (const row of cases) {
    await upsertCase(client, datasetName, row, existing.get(row.id));
  }
}

async function main(): Promise<void> {
  const publicKey = process.env.LANGFUSE_PUBLIC_KEY;
  const secretKey = process.env.LANGFUSE_SECRET_KEY;
  if (!publicKey || !secretKey) {
    throw new Error("LANGFUSE_PUBLIC_KEY and LANGFUSE_SECRET_KEY are required");
  }
  const client = new LangfuseClient({
    publicKey,
    secretKey,
    baseUrl: baseUrl(),
  });

  const policy = loadJsonl("policy/cases").filter((c) => c.suite === "policy");
  const router = loadJsonl("router/cases").filter((c) => c.suite === "router");

  await syncDataset(client, POLICY_DATASET, policy);
  await syncDataset(client, ROUTER_DATASET, router);
  await client.flush();
  console.log(`Synced ${policy.length} policy and ${router.length} router dataset items to ${baseUrl()}`);
}

try {
  await main();
} catch (err: unknown) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}