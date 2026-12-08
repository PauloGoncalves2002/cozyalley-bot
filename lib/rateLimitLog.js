// Discord rate limits, for the console. discord.js waits on them by itself, so they aren't
// errors; but a long job (the history import) hits one every few seconds, which buried the
// log. The first wait on a route is shown, then one summary line per route per minute.

const WINDOW = 60_000

function createRateLimitLog(log = console.warn, now = Date.now) {
    const routes = new Map() // "GET /route" -> { since, count, longest }

    function flush(key, r) {
        if (r.count) log(`Discord rate limit: ${key}, ${r.count} more wait(s) in the last ${Math.round((now() - r.since) / 1000)} s (longest ${(r.longest / 1000).toFixed(1)} s)`)
    }

    /** discord.js's rest 'rateLimited' event. */
    function onRateLimited(info) {
        const key = `${info.method} ${info.route}`
        const r = routes.get(key)
        if (!r || now() - r.since >= WINDOW) {
            if (r) flush(key, r)
            routes.set(key, { since: now(), count: 0, longest: 0 })
            log(`Discord rate limit: ${key}, waiting ${info.timeToReset} ms${info.global ? ' (global)' : ''}`)
            return
        }
        r.count++
        r.longest = Math.max(r.longest, info.timeToReset)
    }

    /** Summaries for routes whose minute is up (call every so often). */
    function tick() {
        for (const [key, r] of routes) {
            if (now() - r.since < WINDOW) continue
            flush(key, r)
            routes.delete(key)
        }
    }

    return { onRateLimited, tick }
}

module.exports = { createRateLimitLog }
