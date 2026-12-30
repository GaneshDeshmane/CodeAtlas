import { processRepo } from "../services/processrepoAst";

const result = await processRepo(
  "https://github.com/GaneshDeshmane/CodeAtlas"
);

console.log("Repository:", result.repository);
console.log("Total files:", result.files.length);

for (const file of result.files) {
  if (file?.astChunks?.length) {
    console.log("\nFile:", file.path);
    console.log("AST chunks:", file.astChunks.length);
    console.log(
      file.astChunks.map(chunk => ({
        name: chunk.name,
        kind: chunk.kind,
        lines: `${chunk.startLine}-${chunk.endLine}`,
      }))
    );
  }
}