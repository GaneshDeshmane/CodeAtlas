import express, { Router } from 'express'
import { storeRepo } from '../services/embedding'
import { normalizeRepoUrl } from '../services/repourl'
import { rateLimit } from '../middleware/rate-limit.middleware'

const ingestRouter = Router()
ingestRouter.use(express.json())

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

    // big repos can take a few minutes
    req.setTimeout(0)
    res.setTimeout(0)

    try {
      await storeRepo(repositoryUrl)
      return res.json({ msg: 'ingested', repository: repositoryUrl })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ msg: 'ingestion failed' })
    }
  }
)

export default ingestRouter