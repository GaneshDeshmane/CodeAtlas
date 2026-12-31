import { Router } from 'express'
import { listChats, createChat } from '../services/chatLock'
import { rateLimit } from '../middleware/rate-limit.middleware'

const chatsRouter = Router()

chatsRouter.use((req, res, next) => {
    if (!req.isAuthenticated()) {
        return res.status(401).json({ msg: 'not logged in' })
    }
    next()
})

chatsRouter.get('/', async (req, res) => {
    return res.json({ chats: await listChats((req.user as { id: string }).id) })
})

chatsRouter.post('/', rateLimit({
    limit: 20,
    windowSec: 60,
    keyPrefix: 'chats'
}), async (req, res) => {
    const chat = await createChat((req.user as { id: string }).id)

    if (!chat) {
        return res.status(409).json({ msg: 'Wait until your repository finishes ingesting.' })
    }

    return res.json({ chat })
})

export default chatsRouter