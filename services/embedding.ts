import { prisma } from "../db/db"
import { processRepo } from "./repository"
import { embedDocuments, insertEmbeddings } from "./retrieval"

export async function storeRepo(repository:string){
    const data = await processRepo(repository)

    // embed first, so the old index stays usable if Ollama fails
    const texts = data.files.flatMap(file => file.chunks.map(chunk => `${file.path}\n${chunk.content}`))
    const embeddings = await embedDocuments(texts)

    await prisma.$transaction(async (tx) => {
        const row = await tx.repository.upsert({
            where : { url : repository },
            update : { name : data.repo, owner : data.owner, path : data.path },
            create : { url : repository, name : data.repo, owner : data.owner, path : data.path },
        })

        // remove the old index, children first
        const where = { files : { repositoryId : row.id } }
        await tx.embedding.deleteMany({ where : { chunk : where } })
        await tx.chunk.deleteMany({ where })
        await tx.files.deleteMany({ where : { repositoryId : row.id } })

        const rows : { chunkId:number, embedding:number[] }[] = []
        let next = 0

        for (const file of data.files) {
            const saved = await tx.files.create({
                data : { path : file.path, fileContent : file.content, repositoryId : row.id },
            })

            const chunks = await tx.chunk.createManyAndReturn({
                data : file.chunks.map(chunk => ({
                    content : chunk.content,
                    position : chunk.position,
                    filesId : saved.id,
                })),
                select : { chunkId : true, position : true },
            })

            // sort by position, so each chunk gets its own embedding
            chunks.sort((a, b) => a.position - b.position)

            for (const chunk of chunks) {
                rows.push({ chunkId : chunk.chunkId, embedding : embeddings[next++]! })
            }
        }

        await insertEmbeddings(tx, rows)
    }, { maxWait : 10_000, timeout : 300_000 })
}