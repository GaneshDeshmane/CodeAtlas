import express, { Router } from 'express'
import { normalizeRepoUrl } from '../services/repourl'
import { getChatRepository, claimRepository, releaseRepository } from '../services/chatLock'
import { latestSha, isCached, startIngestion, jobStatus } from '../services/ingestCache'
import { rateLimit } from '../middleware/rate-limit.middleware'

const ingestRouter = Router()
ingestRouter.use(express.json())

const lockedMessage = (url: string) => `This chat is locked to ${url}. Start a new chat for another repository.`

ingestRouter.post(
  '/',
  (req, res, next) => {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ msg: 'not logged in' })
    }
    next()
  },
  rateLimit({
    limit: 5,
    windowSec: 60,
    keyPrefix: 'repo-ingestion',
  }),
  async (req, res) => {
    const { repository, chatId } = req.body ?? {}

    if (typeof repository !== 'string' || !repository || typeof chatId !== 'string' || !chatId) {
      return res.status(400).json({ msg: 'repository and chatId are required' })
    }

    const repositoryUrl = normalizeRepoUrl(repository)

    if (!repositoryUrl) {
      return res.status(400).json({ msg: 'Enter a valid https://github.com/owner/repo URL' })
    }

    const userId = (req.user as { id: string }).id
    const current = await getChatRepository(userId, chatId)

    if (current === null) {
      return res.status(404).json({ msg: 'Chat not found' })
    }
    if (current && current !== repositoryUrl) {
      return res.status(409).json({ msg: lockedMessage(current) })
    }

    // check the repository exists before locking, so a typo does not lock the chat
    let sha: string
    try {
      sha = await latestSha(repositoryUrl)
    } catch (error) {
      console.error(error)
      return res.status(400).json({ msg: 'Repository not found or not accessible' })
    }

    const locked = await claimRepository(userId, chatId, repositoryUrl)

    if (locked !== repositoryUrl) {
      return res.status(409).json({ msg: locked ? lockedMessage(locked) : 'Chat not found' })
    }

    if (await isCached(repositoryUrl, sha)) {
      return res.json({ msg: 'ingested', repository: repositoryUrl, cached: true })
    }

    await startIngestion(repositoryUrl, sha, () => releaseRepository(userId, chatId, repositoryUrl))

    return res.status(202).json({ msg: 'processing', repository: repositoryUrl, cached: false })
  }
)

ingestRouter.get('/status', async (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ msg: 'not logged in' })
  }

  const repositoryUrl = normalizeRepoUrl(String(req.query.repository ?? ''))

  if (!repositoryUrl) {
    return res.status(400).json({ msg: 'Enter a valid https://github.com/owner/repo URL' })
  }

  const status = await jobStatus(repositoryUrl)

  if (status === 'failed' || status === 'unknown') {
    await releaseRepository((req.user as { id: string }).id, String(req.query.chatId ?? ''), repositoryUrl)
  }

  return res.json({ status })
})

export default ingestRouter