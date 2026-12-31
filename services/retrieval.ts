import { Prisma } from "../generated/prisma/client"
import { prisma } from "../db/db"
import type { OllamaEmbedResponse } from "./types"

const OLLAMA_API = process.env.OLLAMA_API ?? "http://localhost:11434"
const EMBED_MODEL = process.env.EMBED_MODEL ?? "nomic-embed-text"
const EMBED_BATCH = 32

async function embed(input: string[]): Promise<number[][]> {
  const response = await fetch(`${OLLAMA_API}/api/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: EMBED_MODEL, input }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Ollama Error (${response.status}): ${errorText}`);
  }

  const data = (await response.json()) as OllamaEmbedResponse;

  return data.embeddings;
}

// nomic-embed-text expects a prefix that says what the text is
export async function generateEmbedding(query: string): Promise<number[]> {
  const [embedding] = await embed([`search_query: ${query}`])

  if (!embedding) throw new Error('no embedding returned')

  return embedding
}

export async function embedDocuments(texts: string[]): Promise<number[][]> {
  const embeddings: number[][] = []
  const start = Date.now()

  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const batch = texts.slice(i, i + EMBED_BATCH)
    embeddings.push(...await embed(batch.map(text => `search_document: ${text}`)))

    const done = embeddings.length
    const rate = done / ((Date.now() - start) / 1000)
    const eta = Math.round((texts.length - done) / rate / 60)
    console.log(`Embedded ${done}/${texts.length} (${rate.toFixed(1)}/s, ~${eta} min left)`)
  }

  return embeddings
}

// takes the transaction, so chunks and embeddings are saved together
export async function insertEmbeddings(
  db: Prisma.TransactionClient,
  items: { chunkId: number, embedding: number[] }[]
) {
  for (let i = 0; i < items.length; i += 500) {
    const rows = items.slice(i, i + 500).map(item =>
      Prisma.sql`(${item.chunkId}, ${`[${item.embedding.join(",")}]`}::vector, now(), now())`
    )

    await db.$executeRaw`
      INSERT INTO "embedding" ("chunkId", "data","createdAt","updatedAt")
      VALUES ${Prisma.join(rows)}
    `
  }
}

export async function Retrieve(text: string, repositoryId: number) {
  const embedding = await generateEmbedding(text)
  const embeddingVector = `[${embedding.join(",")}]`

  const resultQuery = await prisma.$queryRaw`
    SELECT
      c."chunkId",
      c."content",
      c."position",
      f."path",
      1 - (e."data" <=> ${embeddingVector}::vector) AS similarity
    FROM "embedding" e
    JOIN "chunk" c
      ON c."chunkId" = e."chunkId"
    JOIN "files" f
      ON f."id" = c."filesId"
    WHERE f."repositoryId" = ${repositoryId}
      AND f."path" !~ '(^|/)(package-lock\\.json|yarn\\.lock|pnpm-lock\\.yaml|bun\\.lockb)$'
    ORDER BY e."data" <=> ${embeddingVector}::vector
    LIMIT 5
  `;
  return resultQuery
}