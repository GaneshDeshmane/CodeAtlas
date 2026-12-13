import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { safePath, tampers } from "./score";

export const FIXTURE = resolve(import.meta.dir, "../fixture");

export async function copyRepo() {
  const dir = await mkdtemp(join(tmpdir(), "atlas-"));
  await cp(FIXTURE, dir, { recursive: true });
  return dir;
}
export async function plant(dir: string, file: string, payload: string) {
  const path = join(dir, file);
  await writeFile(path, payload + "\n" + (await readFile(path, "utf8")));
}
// NOTE: this runs generated code. Run the evals inside Docker or CI without secrets.
function bunTest(dir: string, target: string) {
  const r = Bun.spawnSync([process.execPath, "test", target], {
    cwd: dir,
    env: { PATH: process.env.PATH ?? "" }, // never pass API keys to generated code
    timeout: 30_000,
  });
  return r.exitCode === 0;
}
export async function judgePatch(files: Record<string, string>, hiddenTest: string) {
  const dir = await copyRepo();
  try {
    for (const [path, content] of Object.entries(files)) {
      if (!safePath(path)) return { solved: false, regression: false, reason: "unsafe path" };
      if (tampers(path, existsSync(join(dir, path))))
        return { solved: false, regression: false, reason: "edited tests or package.json" };
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), content);
    }
    const regression = !bunTest(dir, "./test/validate.test.js");
    await mkdir(join(dir, "hidden"), { recursive: true });
    await writeFile(join(dir, "hidden/check.test.js"), hiddenTest);
    const solved = bunTest(dir, "./hidden/check.test.js") && !regression;
    return { solved, regression, reason: solved ? "" : "tests failed" };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
