import express, { Router } from 'express'
import { scanRepo } from '../services/scanner'
import { normalizeRepoUrl } from '../services/repourl'
import { rateLimit } from '../middleware/rate-limit.middleware'

const scanRouter = Router()
scanRouter.use(express.json())

scanRouter.post('/', rateLimit({
    limit: 5,
    windowSec: 60,
    keyPrefix: 'scan'
}), async function (req, res) {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ msg: 'not logged in' })
    }
    const { repository } = req.body ?? {}
    const repositoryUrl = typeof repository === 'string' ? normalizeRepoUrl(repository) : null

    if (!repositoryUrl) {
        return res.status(400).json({ msg: 'Enter a valid https://github.com/owner/repo URL' })
    }

    try {
        return res.json(await scanRepo(repositoryUrl))
    } catch (error) {
        console.error(error)
        return res.status(500).json({ msg: 'Scan failed. Check that the repository is public.' })
    }
})

export default scanRouter