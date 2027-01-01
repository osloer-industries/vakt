export function uniqueSortedStrings(values: string[]): string[] {
  const copy = [...new Set(values)];
  copy.sort((a, b) => a.localeCompare(b));
  return copy;
}