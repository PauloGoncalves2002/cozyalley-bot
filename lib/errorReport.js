const config = require('../config')
const logs = require('./logs')
const { version } = require('./version')

// Every console.error line is also posted to the channels set for "Erros" in Configurações → Logs e
// arquivos (by default the errors channel; in dev mode only ERROR_CHANNEL), so crashes can be
// seen (and picked up automatically) without opening the web panel. It talks to the Discord REST
// API directly with the bot token, so it works before the bot has logged in and while it is
// crashing. Identical errors within a few minutes are posted once, with a count.

const API = 'https://discord.com/api/v10'
const BATCH_MS = 2000 // wait this long for more lines before posting, so a burst becomes one message
const DEDUPE_MS = 10 * 60 * 1000
const MAX_MESSAGE = 1900 // Discord's limit is 2000 characters

let token = null
let queue = [] // { t, msg, count }
const seen = new Map() // error text -> time it was last posted
let timer = null
let sending = Promise.resolve()

/** The channel IDs errors go to, read each time (they can change in the web panel). */
const channelIds = () => (config.logging.errors?.channels ?? []).filter((ref) => /^\d{15,21}$/.test(ref))

/** Starts posting errors. */
function start(botToken) {
    token = botToken
    if (!token) return
    logs.events.on('line', (entry) => {
        if (entry.level === 'error') add(entry)
    })
}

/** Error text without the parts that change every time (timestamps, IDs), to spot repeats. */
function fingerprint(msg) {
    return msg
        .split('\n')
        .slice(0, 3)
        .join('\n')
        .replace(/\d{5,}/g, '#')
}

function add(entry) {
    if (!channelIds().length) return // no channel for errors (Configurações → Logs e arquivos)
    const key = fingerprint(entry.msg)
    const same = queue.find((e) => fingerprint(e.msg) === key)
    if (same) same.count++
    else {
        const last = seen.get(key)
        if (last && entry.t - last < DEDUPE_MS) return
        queue.push({ t: entry.t, msg: entry.msg, count: 1 })
    }
    timer ??= setTimeout(flush, BATCH_MS)
    timer.unref?.()
}

/** Turns queued errors into Discord messages, each under the character limit. */
function format(entries, mode = config.mode, ver = version) {
    const header = `**Erro** — bot ${mode} v${ver.number} (${ver.shortCommit})`
    return entries.map(({ t, msg, count }) => {
        const when = `<t:${Math.floor(new Date(t).getTime() / 1000)}:T>`
        const times = count > 1 ? ` ×${count}` : ''
        const intro = `${header} ${when}${times}\n`
        const room = MAX_MESSAGE - intro.length - 8
        const body = msg.length > room ? `${msg.slice(0, room - 1)}…` : msg
        return `${intro}\`\`\`\n${body.replaceAll('```', "'''")}\n\`\`\``
    })
}

async function post(content, channelId) {
    const res = await fetch(`${API}/channels/${channelId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(5000),
    })
    if (res.status === 429) {
        const { retry_after: wait = 1 } = await res.json().catch(() => ({}))
        await new Promise((r) => setTimeout(r, Math.min(wait, 5) * 1000))
        return post(content, channelId)
    }
    // Not console.error: that would report the reporting failure, forever
    if (!res.ok) process.stderr.write(`Error report: Discord answered ${res.status}\n`)
}

/** Posts everything queued now. Awaited before the process exits on a crash. */
function flush() {
    clearTimeout(timer)
    timer = null
    const entries = queue
    queue = []
    for (const e of entries) seen.set(fingerprint(e.msg), e.t)
    for (const [key, t] of seen) if (Date.now() - t > DEDUPE_MS) seen.delete(key)
    sending = sending.then(async () => {
        for (const content of format(entries)) {
            for (const channelId of channelIds()) {
                await post(content, channelId).catch((err) => process.stderr.write(`Error report: could not post (${err.message})\n`))
            }
        }
    })
    return sending
}

module.exports = { start, flush, format, fingerprint }
