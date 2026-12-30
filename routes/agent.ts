import express, { Router } from 'express'
import { Retrieve } from '../services/retrieval'
import { prisma } from '../db/db'
import { rateLimit } from "../middleware/rate-limit.middleware";

const NVIDIA_API = process.env.NVIDIA_API ?? 'https://integrate.api.nvidia.com/v1'
const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY
const ANSWER_MODEL = process.env.ANSWER_MODEL ?? 'nvidia/nemotron-3.5-super-vl-120b-a12b'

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

        const nvidiaResponse = await fetch(`${NVIDIA_API}/chat/completions`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${NVIDIA_API_KEY}`
            },
            body: JSON.stringify({
                model: ANSWER_MODEL,
                messages: [{ role: 'user', content: prompt }],
                stream: false,
                temperature: 0.2,
                max_tokens: 2048,
                chat_template_kwargs: { enable_thinking: false }
            })
        })

        if (!nvidiaResponse.ok) {
            throw new Error(`NVIDIA error: ${nvidiaResponse.status} ${await nvidiaResponse.text()}`)
        }
        const data = await nvidiaResponse.json() as {
            choices: { message: { content: string } }[]
        }

        return res.json({
            answer: data.choices[0]?.message.content ?? '',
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