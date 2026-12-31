import { randomUUID } from 'node:crypto'
import redis from '../infrastructure/redis'
import { prisma } from '../db/db'

// one redis hash per user: chatId -> repository url ("" until a repo is locked)
const chatsKey = (userId: string) => `chats:${userId}`

// lua runs atomically, so two tabs cannot break the rules
const CREATE_SCRIPT = `
    local all = redis.call("HGETALL", KEYS[1])
    for i = 1, #all, 2 do
        if all[i + 1] == "" then return all[i] end
    end
    redis.call("HSET", KEYS[1], ARGV[1], "")
    return ARGV[1]
`

const CLAIM_SCRIPT = `
    local current = redis.call("HGET", KEYS[1], ARGV[1])
    if current == false then return false end
    if current == "" then
        redis.call("HSET", KEYS[1], ARGV[1], ARGV[2])
        return ARGV[2]
    end
    return current
`

const RELEASE_SCRIPT = `
    if redis.call("HGET", KEYS[1], ARGV[1]) == ARGV[2] then
        redis.call("HSET", KEYS[1], ARGV[1], "")
    end
    return 1
`

export async function isIngested(url: string) {
    const row = await prisma.repository.findFirst({
        where: { url, files: { some: {} } },
        select: { id: true }
    })
    return row !== null
}

export async function listChats(userId: string) {
    const all = await redis.hGetAll(chatsKey(userId))

    return Object.entries(all)
        .map(([id, repository]) => ({ id, repository: String(repository) }))
        .sort((a, b) => b.id.localeCompare(a.id))
}

// a new chat is allowed only when every older repository has finished ingesting
export async function createChat(userId: string) {
    for (const chat of await listChats(userId)) {
        if (chat.repository && !(await isIngested(chat.repository))) return null
    }

    // starts with the time, so chats sort by age
    const id = await redis.eval(CREATE_SCRIPT, {
        keys: [chatsKey(userId)],
        arguments: [`${Date.now()}-${randomUUID()}`]
    }) as string

    return { id, repository: '' }
}

export async function getChatRepository(userId: string, chatId: string) {
    const value = await redis.hGet(chatsKey(userId), chatId)
    return value == null ? null : String(value)
}

// returns the repository this chat is locked to, or null if the chat does not exist
export async function claimRepository(userId: string, chatId: string, url: string) {
    return await redis.eval(CLAIM_SCRIPT, {
        keys: [chatsKey(userId)],
        arguments: [chatId, url]
    }) as string | null
}

// unlock only when the first ingestion failed
export async function releaseRepository(userId: string, chatId: string, url: string) {
    if (await isIngested(url)) return

    await redis.eval(RELEASE_SCRIPT, {
        keys: [chatsKey(userId)],
        arguments: [chatId, url]
    })
}