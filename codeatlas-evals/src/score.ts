export const unique = (xs: string[]) => [...new Set(xs)];

// File-level precision@k: share of the top-k chunks that come from an expected file.
export function precisionAtK(retrieved: string[], expected: string[], k = 5) {
  const top = retrieved.slice(0, k);
  return top.length ? top.filter((f) => expected.includes(f)).length / top.length : 0;
}
// File-level recall@k: share of expected files found in the top-k chunks.
export function recallAtK(retrieved: string[], expected: string[], k = 5) {
  const top = retrieved.slice(0, k);
  return expected.filter((f) => top.includes(f)).length / expected.length;
}
export function hasKeywords(text: string, groups: string[][]) {
  const t = text.toLowerCase();
  return groups.every((g) => g.some((w) => t.includes(w.toLowerCase())));
}
export const abstained = (text: string) =>
  /(could ?n[o']t|can ?not|can't|did ?n[o']t|unable to) (find|locate|determine)|no (such|evidence|mention|implementation)|(does ?n[o']t|does not|is not|isn't) (exist|appear|contain|include|have|implemented|present|configured)|not (found|enough (information|evidence))/i.test(text);

// 95% Wilson interval, so small samples are reported honestly.
export function wilson(pass: number, n: number): [number, number] {
  if (!n) return [0, 0];
  const z = 1.96, p = pass / n, d = 1 + (z * z) / n;
  const mid = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (mid - half) / d), Math.min(1, (mid + half) / d)];
}
export function safePath(path: string) {
  return !path.startsWith("/") && !path.split(/[\\/]/).includes("..");
}
// A patch may add tests but must never rewrite existing tests or the test command.
export function tampers(path: string, existing: boolean) {
  return path === "package.json" || (existing && /(^|\/)test\/|\.(test|spec)\./.test(path));
}
