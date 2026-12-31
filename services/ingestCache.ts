import redis from '../infrastructure/redis'
import { githubParser } from './github'
import { isIngested } from './chatLock'
import { storeRepo } from './embedding'

// change v1 to v2 when you change chunking or the embedding model
const indexedKey = (url: string) => `indexed:v1:${url}`
const jobKey = (url: string) => `ingest-job:${url}`

// one small request that gives the latest commit id
export async function latestSha(url: string) {
    const { owner, repo } = githubParser(url)

    const response = await fetch(`https://api.github.com/repos/${owner}/${repo}/commits/HEAD`, {
        headers: {
            'Authorization': `Bearer ${process.env.GITHUB_TOKEN}`,
            'Accept': 'application/vnd.github.sha'
        }
    })

    if (!response.ok) {
        throw new Error(`GitHub error ${response.status}`)
    }

    return await response.text()
}

// true when the database already has this exact commit
export async function isCached(url: string, sha: string) {
    return await redis.get(indexedKey(url)) === sha && await isIngested(url)
}

export async function startIngestion(url: string, sha: string, onFail: () => Promise<void>) {
    // NX: only one job per repository, even across users
    const started = await redis.set(jobKey(url), 'processing', { NX: true, EX: 60 })

    if (!started) {
        if (await redis.get(jobKey(url)) === 'processing') return
        await redis.set(jobKey(url), 'processing', { EX: 60 })
    }

    // keeps the job alive; if the server dies, the key expires in 60s
    const heartbeat = setInterval(() => {
        redis.expire(jobKey(url), 60).catch(console.error)
    }, 20_000)

    // no await: runs in the background
    storeRepo(url)
        .then(async () => {
            await redis.set(indexedKey(url), sha)
            await redis.set(jobKey(url), 'ingested', { EX: 600 })
        })
        .catch(async (error) => {
            console.error(error)
            await redis.set(jobKey(url), 'failed', { EX: 600 })
            await onFail()
        })
        .catch(console.error)
        .finally(() => clearInterval(heartbeat))
}

export async function jobStatus(url: string) {
    const status = await redis.get(jobKey(url))

    if (status) return String(status)

    return await isIngested(url) ? 'ingested' : 'unknown'
}