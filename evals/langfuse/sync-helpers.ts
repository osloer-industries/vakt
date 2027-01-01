export interface SyncCaseRow {
  id: string;
  suite: string;
  category: string;
  class: string;
  source: string;
  input: unknown;
  expected: unknown;
  server?: string;
  policy?: string;
  config?: string;
}

export function datasetMetadata(row: SyncCaseRow): Record<string, string> {
  return {
    case_id: row.id,
    suite: row.suite,
    category: row.category,
    class: row.class,
    source: row.source,
  };
}

export function datasetInput(row: SyncCaseRow): Record<string, unknown> {
  return {
    suite: row.suite,
    class: row.class,
    category: row.category,
    ...(row.server ? { server: row.server } : {}),
    ...(row.policy ? { policy: row.policy } : {}),
    ...(row.config ? { config: row.config } : {}),
    payload: row.input,
  };
}

export function mergeCaseIndex(
  existing: Map<string, string>,
  caseId: string,
  itemId: string,
): Map<string, string> {
  const next = new Map(existing);
  next.set(caseId, itemId);
  return next;
}