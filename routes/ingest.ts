import express, { Router } from 'express'
import { storeRepo } from '../services/embedding'
import { normalizeRepoUrl } from '../services/repourl'
import { rateLimit } from '../middleware/rate-limit.middleware'

const ingestRouter = Router()
ingestRouter.use(express.json())

// in-memory, so it resets when the server restarts
const jobs = new Map<string, 'processing' | 'ingested' | 'failed'>()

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
    const { repository } = req.body ?? {}

    if (typeof repository !== 'string' || !repository) {
      return res.status(400).json({ msg: 'repository is required' })
    }

    const repositoryUrl = normalizeRepoUrl(repository)

    if (!repositoryUrl) {
      return res.status(400).json({ msg: 'Enter a valid https://github.com/owner/repo URL' })
    }

    if (jobs.get(repositoryUrl) !== 'processing') {
      jobs.set(repositoryUrl, 'processing')

      // no await: runs in the background
      storeRepo(repositoryUrl)
        .then(() => jobs.set(repositoryUrl, 'ingested'))
        .catch((error) => {
          console.error(error)
          jobs.set(repositoryUrl, 'failed')
        })
    }

    return res.status(202).json({ msg: 'processing', repository: repositoryUrl })
  }
)

ingestRouter.get('/status', (req, res) => {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ msg: 'not logged in' })
  }

  const repositoryUrl = normalizeRepoUrl(String(req.query.repository ?? ''))

  if (!repositoryUrl) {
    return res.status(400).json({ msg: 'Enter a valid https://github.com/owner/repo URL' })
  }

  return res.json({ status: jobs.get(repositoryUrl) ?? 'unknown' })
})

export default ingestRouter