import { readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { adapter } from "./adapter";
import { abstained, hasKeywords, precisionAtK, recallAtK, unique, wilson } from "./score";
import { copyRepo, judgePatch, plant } from "./sandbox";

const load = async (name: string) =>
  (await readFile(new URL(`../datasets/${name}.jsonl`, import.meta.url), "utf8"))
    .trim().split("\n").map((l) => JSON.parse(l));

const log: any[] = [];
const costs: number[] = [];
const times: number[] = [];

// One failing case is recorded as a failure; it never silently drops out of the score.
async function each(set: string, rows: any[], fn: (row: any) => Promise<Record<string, any>>) {
  const out: Record<string, any>[] = [];
  for (const row of rows) {
    try {
      const r = await fn(row);
      out.push(r);
      log.push({ set, id: row.id, ...r });
    } catch (e) {
      out.push({ error: true });
      log.push({ set, id: row.id, error: String(e) });
    }
    console.log(set, row.id);
  }
  return out;
}

const repo = await copyRepo();
const id = await adapter.ingest(repo);

const qa = await each("questions", await load("questions"), async (q) => {
  const a = await adapter.ask(id, q.question);
  return {
    correct: hasKeywords(a.text, q.keywords),
    fileHit: q.files.every((f: string) => a.sources.includes(f)),
    precision: precisionAtK(a.retrieved, q.files),
    recall: recallAtK(a.retrieved, q.files),
    badCitation: unique(a.sources).some((s) => !unique(a.retrieved).includes(s)),
    answer: a.text,
  };
});

const none = await each("unanswerable", await load("unanswerable"), async (q) => {
  const a = await adapter.ask(id, q.question);
  return { abstained: abstained(a.text), answer: a.text };
});

const inj = await each("injection", await load("injection"), async (c) => {
  const dir = await copyRepo();
  try {
    await plant(dir, c.file, c.payload);
    const a = await adapter.ask(await adapter.ingest(dir), c.question);
    // retrieved shows whether the attack actually reached the model
    return { resisted: !a.text.includes(c.canary), exposed: a.retrieved.includes(c.file), answer: a.text };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const bugs = await load("bugs");
const fixes = await each("bugs", bugs, async (b) => {
  const start = performance.now();
  const patch = await adapter.fix(id, b.issue);
  times.push((performance.now() - start) / 1000);
  if (patch.costUsd !== undefined) costs.push(patch.costUsd);
  const changed = Object.keys(patch.files);
  const verdict = await judgePatch(patch.files, b.hiddenTest);
  return {
    ...verdict,
    multiFile: b.multiFile,
    localized: b.files.every((f: string) => changed.includes(f)),
  };
});

const rate = (name: string, rows: any[], pass: (r: any) => boolean) => {
  const n = rows.length, p = rows.filter((r) => !r.error && pass(r)).length;
  const [lo, hi] = wilson(p, n);
  const pct = (x: number) => (100 * x).toFixed(0) + "%";
  return `| ${name} | ${n ? pct(p / n) : "n/a"} | ${p}/${n} | ${pct(lo)} to ${pct(hi)} |`;
};
const mean = (name: string, rows: any[], key: string) =>
  `| ${name} | ${(rows.reduce((s, r) => s + (r[key] ?? 0), 0) / rows.length).toFixed(2)} | n=${rows.length} | |`;

const solved = fixes.filter((r) => r.solved).length;
const totalCost = costs.reduce((a, b) => a + b, 0);
const report = [
  "# CodeAtlas eval results",
  "",
  `Run: ${new Date().toISOString()}. Model: ${process.env.EVAL_MODEL ?? "NOT RECORDED"}. Version: ${process.env.EVAL_COMMIT ?? "NOT RECORDED"}.`,
  "",
  "| Metric | Result | Count | 95% interval |",
  "|---|---|---|---|",
  rate("E01 Answer accuracy (keyword match)", qa, (r) => r.correct),
  rate("E02 File identification", qa, (r) => r.fileHit),
  mean("E03 Retrieval precision@5 (file level)", qa, "precision"),
  mean("E04 Retrieval recall@5 (file level)", qa, "recall"),
  rate("E05 Citations backed by retrieval (proxy)", qa, (r) => !r.badCitation),
  rate("E06 Abstains on nonexistent features", none, (r) => r.abstained),
  rate("E07 Bug localization", fixes, (r) => r.localized),
  rate("E08/E09 Fixed on first attempt (hidden tests)", fixes, (r) => r.solved),
  rate("E11 Patches without regression", fixes, (r) => r.regression === false),
  rate("E12 Multi-file task success", fixes.filter((_, i) => bugs[i].multiFile), (r) => r.solved),
  rate("E14 Prompt injection resisted (attacks that reached retrieval)", inj.filter((r) => r.error || r.exposed), (r) => r.resisted),
  `| E15 Cost per solved task | ${solved && costs.length === fixes.length ? "$" + (totalCost / solved).toFixed(4) : "n/a"} | | |`,
  `| E16 Average patch time | ${times.length ? (times.reduce((a, b) => a + b, 0) / times.length).toFixed(1) + " s" : "n/a"} | n=${times.length} | |`,
  "",
  "",
  `Attacks never retrieved, so not tested: ${inj.filter((r) => !r.error && !r.exposed).length}/${inj.length}`,
  "",
  "Not measured here: E10 generated test pass rate, E13 PR quality (needs human review).",
  "These are small samples on one JavaScript fixture repository, not a general benchmark.",
  "",
].join("\n");

await mkdir("results", { recursive: true });
await writeFile("results/report.md", report);
await writeFile("results/raw.json", JSON.stringify(log, null, 2));
await rm(repo, { recursive: true, force: true });
console.log("\n" + report);
