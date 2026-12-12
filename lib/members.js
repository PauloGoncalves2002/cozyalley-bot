const log = require('./logRoutes')
// Fetching every member of a server goes through the gateway, and Discord allows only one such
// request per server every ~30 seconds. Several features need the full list at startup, so they
// share one fetch here: calls made while one is running wait for it, and a list fetched in the
// last few minutes is reused (the GuildMembers intent keeps the cache current after that).
// A rate-limited request is retried once Discord says it can be.

const REUSE_MS = 5 * 60 * 1000
const MAX_TRIES = 3

const running = new Map() // guild ID -> promise of the fetch
const fetchedAt = new Map() // guild ID -> time of the last complete fetch

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function fetchWithRetry(guild) {
    for (let attempt = 1; ; attempt++) {
        try {
            return await guild.members.fetch()
        } catch (err) {
            const wait = err?.data?.retry_after
            if (err?.name !== 'GatewayRateLimitError' || !wait || attempt >= MAX_TRIES) throw err
            log.warn('rateLimits', `Members: fetch rate limited, retrying in ${Math.ceil(wait)} s`)
            await sleep(wait * 1000 + 500)
        }
    }
}

/** Every member of `guild` (a Collection), fetching them only when needed. */
function fetchAllMembers(guild, { now = Date.now } = {}) {
    if (now() - (fetchedAt.get(guild.id) ?? -Infinity) < REUSE_MS) return Promise.resolve(guild.members.cache)
    if (running.has(guild.id)) return running.get(guild.id)

    const promise = fetchWithRetry(guild)
        .then((members) => {
            fetchedAt.set(guild.id, now())
            return members
        })
        .finally(() => running.delete(guild.id))
    running.set(guild.id, promise)
    return promise
}

module.exports = { fetchAllMembers, _test: { reset: () => (running.clear(), fetchedAt.clear()) } }
