import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client"
import OpenAI from "openai";
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });
// const OLLAMA_API = process.env.OLLAMA_API
const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY
const EMBEDDING_MODEL = 'nvidia/nemotron-3-embed-1b' // 2048 dimensions

async function generateEmbedding(text: string, inputType: 'query' | 'passage'): Promise<number[]> {
    if (!NVIDIA_API_KEY) {
        throw new Error('NVIDIA_API_KEY environment variable not set')
    }
    const nvidia = new OpenAI({
        apiKey: NVIDIA_API_KEY,
        baseURL: 'https://integrate.api.nvidia.com/v1',
        maxRetries: 5,
    })
    const params = {
        model: EMBEDDING_MODEL,
        input: text,
        encoding_format: 'float' as const,
        input_type: inputType,
        truncate: 'END',
    }
    const repo = await nvidia.embeddings.create(params)
    const embedding = repo.data[0]?.embedding
    if (!embedding) {
        throw new Error('NVIDIA returned no embedding')
    }
    return embedding
}


export async function storeEmbedding(chunkId: number, content: string) {
    const embedding = await generateEmbedding(content, 'passage')
    const embeddingVector = `[${embedding.join(",")}]`
    await prisma.$executeRaw`
        INSERT INTO "embedding" ("chunkId", "data","createdAt","updatedAt")
        VALUES (${chunkId}, ${embeddingVector}::vector,now(),now())
    `
}

export async function Retrieve(text: string, repositoryId: number) {
  const embedding = await generateEmbedding(text, 'query')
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