import { Router } from 'express'
import { storeRepo } from '../services/embedding'
import { rateLimit } from '../middleware/rate-limit.middleware'

const ingestRouter = Router()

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
    const { repository } = req.body

    if (!repository) {
      return res.status(400).json({ msg: 'repository is required' })
    }

    try {
      await storeRepo(repository)
      return res.json({ msg: 'ingested', repository })
    } catch (error) {
      console.error(error)
      return res.status(500).json({ msg: 'ingestion failed' })
    }
  }
)

export default ingestRouter