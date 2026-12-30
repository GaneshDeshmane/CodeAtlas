import express, { Router } from 'express'
import { Retrieve } from '../services/retrieval'
import { normalizeRepoUrl } from '../services/repourl'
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

    const send = (event: object) => res.write(`data: ${JSON.stringify(event)}\n\n`)
    const controller = new AbortController()
    let heartbeat: ReturnType<typeof setInterval> | undefined
    let timeout: ReturnType<typeof setTimeout> | undefined

    try {
        const repositoryRow = await prisma.repository.findUnique({
            where: { url: normalizeRepoUrl(repository) || repository.trim() }
        })
        if (!repositoryRow) {
            return res.status(404).json({
                msg: 'Repository not ingested yet. Call the ingest endpoint first.'
            })
        }

        // start the stream before any slow work
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache, no-transform',
            'X-Accel-Buffering': 'no'
        })
        res.write(': start\n\n')
        res.on('close', () => controller.abort())
        heartbeat = setInterval(() => res.write(': ping\n\n'), 5000)

        console.log('[ask] retrieving...')
        let started = Date.now()
        const chunks = await Retrieve(question, repositoryRow.id) as {
            chunkId: number
            content: string
            position: number
            path: string
            similarity: number
        }[]
        console.log(`[ask] retrieved ${chunks.length} chunks in ${Date.now() - started}ms`)

        send({
            type: 'sources',
            sources: chunks.map(c => ({
                chunkId: c.chunkId,
                path: c.path,
                position: c.position,
                similarity: c.similarity,
                preview: c.content.slice(0, 200)
            }))
        })

        if (chunks.length === 0) {
            send({ type: 'token', text: "I couldn't find anything relevant to that question in this repository." })
            send({ type: 'done' })
            return res.end()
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

        console.log('[ask] calling NVIDIA...')
        started = Date.now()
        timeout = setTimeout(() => controller.abort(new Error('NVIDIA timed out')), 180_000)

        const nvidiaResponse = await fetch(`${NVIDIA_API}/chat/completions`, {
            method: 'POST',
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${NVIDIA_API_KEY}`
            },
            body: JSON.stringify({
                model: ANSWER_MODEL,
                messages: [{ role: 'user', content: prompt }],
                stream: true,
                temperature: 0.2,
                max_tokens: 2048,
                chat_template_kwargs: { enable_thinking: false }
            })
        })
        console.log(`[ask] NVIDIA replied ${nvidiaResponse.status} in ${Date.now() - started}ms`)

        if (!nvidiaResponse.ok || !nvidiaResponse.body) {
            throw new Error(`NVIDIA error: ${nvidiaResponse.status} ${await nvidiaResponse.text()}`)
        }

        const decoder = new TextDecoder()
        let buffer = ''

        for await (const part of nvidiaResponse.body as any) {
            buffer += decoder.decode(part, { stream: true })
            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''

            for (const line of lines) {
                if (!line.startsWith('data:')) continue
                const payload = line.slice(5).trim()
                if (!payload || payload === '[DONE]') continue

                const text = JSON.parse(payload).choices?.[0]?.delta?.content
                if (text) send({ type: 'token', text })
            }
        }

        send({ type: 'done' })
        res.end()

    } catch (error) {
        console.error(error)
        if (!res.headersSent) {
            return res.status(500).json({ msg: 'Failed to analyze repository' })
        }
        send({ type: 'error', msg: 'Failed to analyze repository' })
        res.end()
    } finally {
        clearInterval(heartbeat)
        clearTimeout(timeout)
    }
})

export default agentRouter