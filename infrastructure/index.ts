import {createClient} from 'redis'
import redis from 'bun'
interface RateComponent{
    key : string,
    limit : number,
    windowsec:number
}
interface Usage{
    allowed : boolean,
    counter : number,
    remaining : number,
    resetAt : number
}
class RateLimiter{
    private client : ReturnType<typeof createClient>
    private key : string
    private limit : number
    private windowsec : number
    constructor({key,limit,windowsec}:RateComponent){
        this.client = createClient({url : 'redis://localhost:6379' })
        this.key = key
        this.limit = limit
        this.windowsec = windowsec
    }
    async checkUsage():Promise<Usage>{
        const count = await this.client.incr(this.key)
        if (count === 1){
            await this.client.expire(this.key,this.windowsec)
        }
        const ttl = await this.client.ttl(this.key)
        return {
            allowed: count <= this.limit,
            counter: count,
            remaining: Math.max(0,this.limit - count),
            resetAt: Date.now() + ttl * 1000
        }
    }
} 