import express, { Router } from 'express'
import { Retrieve } from '../services/retrieval'
import { prisma } from '../db/db'
import { rateLimit } from "../middleware/rate-limit.middleware";

const OLLAMA_API = process.env.OLLAMA_API ?? 'http://localhost:11434'
const ANSWER_MODEL = process.env.ANSWER_MODEL ?? 'qwen2.5:3b'

const agentRouter = Router()
agentRouter.use(express.json())

agentRouter.post('/', rateLimit({
    limit: 20,
    windowSec: 60,
    keyPrefix: "agent"
}), async function (req, res) {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ msg: "not logged in" });
    }
    const { repository, question } = req.body ?? {}

    if (typeof repository !== 'string' || repository.length === 0) {
        return res.status(400).json({ msg: 'repository is required' })
    }
    if (typeof question !== 'string' || question.length === 0) {
        return res.status(400).json({ msg: 'question is required' })
    }

    try {
        const repositoryRow = await prisma.repository.findUnique({
            where: { url: repository.trim() }
        })
        if (!repositoryRow) {
            return res.status(404).json({
                msg: 'Repository not ingested yet. Call the ingest endpoint first.'
            })
        }
        const chunks = await Retrieve(question, repositoryRow.id) as {
            chunkId: number
            content: string
            position: number
            path: string
            similarity: number
        }[]

        if (chunks.length === 0) {
            return res.json({
                answer: "I couldn't find anything relevant to that question in this repository.",
                sources: []
            })
        }

        const context = chunks
            .map((c, i) => `[source ${i + 1}] ${c.path}\n${c.content}`)
            .join('\n\n---\n\n')

        const prompt = `You are a senior software engineer helping a user understand a codebase.
Using ONLY the code context below, answer the user's question. Cite sources using [source N] notation.
Do not invent code or files that are not shown to you.
If the context doesn't contain enough information to answer, say so.
Context:
${context}
Question: ${question}`

        const ollamaResponse = await fetch(`${OLLAMA_API}/api/generate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: ANSWER_MODEL,
                prompt,
                stream: false,
                options: { num_ctx: 8192 }
            })
        })

        if (!ollamaResponse.ok) {
            throw new Error(`Ollama error: ${ollamaResponse.status}`)
        }
        const data = await ollamaResponse.json() as { response: string }

        return res.json({
            answer: data.response,
            sources: chunks.map(c => ({
                chunkId: c.chunkId,
                path: c.path,
                position: c.position,
                similarity: c.similarity,
                preview: c.content.slice(0, 200)
            }))
        })

    } catch (error) {
        console.error(error)
        return res.status(500).json({ msg: 'Failed to analyze repository' })
    }
})

export default agentRouter