
import { createClient } from "redis";

interface RateComponent {
    key: string;
    limit: number;
    windowSec: number;
}

interface Usage {
    allowed: boolean;
    counter: number;
    remaining: number;
    resetAt: number;
}

type RedisClient = ReturnType<typeof createClient>;

const RATE_LIMIT_SCRIPT = `
    local count = redis.call("INCR", KEYS[1])

    if count == 1 then
        redis.call("EXPIRE", KEYS[1], ARGV[1])
    end

    local ttl = redis.call("TTL", KEYS[1])

    return {count, ttl}
`;

class RateLimiter {
    constructor(
        private client: RedisClient
    ) {}

    async checkUsage({
        key,
        limit,
        windowSec
    }: RateComponent): Promise<Usage> {

        if (!key || limit <= 0 || windowSec <= 0) {
            throw new Error("Invalid rate limiter configuration");
        }

        const result = await this.client.eval(
            RATE_LIMIT_SCRIPT,
            {
                keys: [key],
                arguments: [String(windowSec)]
            }
        ) as [number, number];

        const [counter, ttl] = result;

        return {
            allowed: counter <= limit,
            counter,
            remaining: Math.max(0, limit - counter),
            resetAt: Date.now() + ttl * 1000
        };
    }
}

export default RateLimiter;
