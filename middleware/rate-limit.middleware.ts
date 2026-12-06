
import type{ Request, Response, NextFunction } from "express";
import redis from "../infrastructure/redis";
import RateLimiter from "../infrastructure/rate-limit";

const rateLimiter = new RateLimiter(redis);

interface RateLimitConfig {
    limit: number;
    windowSec: number;
    keyPrefix?: string;
}

export const rateLimit = ({
    limit,
    windowSec,
    keyPrefix = "rate-limit"
}: RateLimitConfig) => {

    return async (
        req: Request,
        res: Response,
        next: NextFunction
    ) => {
        try {
            const userId = req.user?.id;

            if (!userId) {
                return res.status(401).json({
                    message: "Unauthorized"
                });
            }

            const usage = await rateLimiter.checkUsage({
                key: `${keyPrefix}:user:${userId}`,
                limit,
                windowSec
            });

            res.setHeader("X-RateLimit-Limit", limit);
            res.setHeader(
                "X-RateLimit-Remaining",
                usage.remaining
            );

            if (!usage.allowed) {
                res.setHeader(
                    "Retry-After",
                    Math.max(
                        1,
                        Math.ceil((usage.resetAt - Date.now()) / 1000)
                    )
                );

                return res.status(429).json({
                    message: "Rate limit exceeded",
                    retryAt: usage.resetAt
                });
            }

            next();

        } catch (error) {
            next(error);
        }
    };
};
