const config = require('../config')
const { backupChannel } = require('./transcripts')

// Every kind of log goes where config.logging says (edited in the web panel, Configurações → Logs e
// arquivos): a console line (also shown in the web panel's Logs page) and/or posts in any number
// of Discord channels. A channel is an ID, or "auto:<name>" for a mods-only channel that is found
// or created by name.
//
//   log('memberNick', 'Member: ana nickname …')            console line + the same text in channels
//   log.console('memberJoin', 'Member joined: …')           console only (the channels get an embed
//   log.post('memberJoin', { embeds: [embed] }, guild)      posted by another module)
//
// Posting never throws: a missing channel or a Discord error only goes to the console.

const AUTO = {
    'auto:dm-log': { name: '📬│dm-log', topic: 'Copy of the DMs the bot sends and receives' },
    'auto:survey-backups': { name: '📁│survey-backups', topic: 'Transcripts of finished welcome surveys' },
    'auto:call-backups': { name: '📁│call-backups', topic: 'Transcripts of the chats of deleted calls' },
}
const SNOWFLAKE = /^\d{15,21}$/
const MAX = 2000
const NO_PINGS = { parse: [] }

let client = null

/** The client, to find the server and its channels (index.js sets it at startup). */
function setClient(c) {
    client = c
}

/** Where `type` goes: { console, channels }. Unknown types go to the console only. */
function route(type) {
    const r = config.logging[type]
    return { console: r?.console !== false, channels: Array.isArray(r?.channels) ? r.channels : [] }
}

const isRef = (ref) => typeof ref === 'string' && (SNOWFLAKE.test(ref) || ref in AUTO)

/** The server (the @everyone role has its ID). */
const server = () => client?.guilds?.cache?.get(config.roles.everyone) ?? null

/** A channel reference as a channel: fetched by ID, or found/created by name for "auto:" ones. */
async function resolve(guild, ref) {
    if (ref in AUTO) return backupChannel(guild, AUTO[ref])
    return guild.channels.cache.get(ref) ?? (await guild.channels.fetch(ref))
}

const clip = (text) => (text.length > MAX ? `${text.slice(0, MAX - 1)}…` : text)

/** Writes the console line of `type`, if its console switch is on. `level`: info, warn or error. */
function toConsole(type, text, level = 'info') {
    if (type !== 'errors' && !route(type).console) return
    if (level === 'error') console.error(text)
    else if (level === 'warn') console.warn(text)
    else console.log(text)
}

/**
 * Posts `payload` (text, or a message object) in every channel `type` goes to. Returns the
 * messages sent. `guild` defaults to the bot's server.
 */
async function post(type, payload, guild = server()) {
    const refs = route(type).channels.filter(isRef)
    if (!refs.length || !guild) return []
    const message = typeof payload === 'string' ? { content: clip(payload) } : { ...payload }
    message.allowedMentions ??= NO_PINGS
    const results = await Promise.allSettled(refs.map(async (ref) => (await resolve(guild, ref)).send(message)))
    const sent = []
    results.forEach((result, i) => {
        if (result.status === 'fulfilled') sent.push(result.value)
        // console.warn, not error: an error would be posted to the errors channel, which may be the one failing
        else console.warn(`Logs: couldn't post a "${type}" log in ${refs[i]}: ${result.reason?.message ?? result.reason}`)
    })
    return sent
}

/** True when `type` posts in at least one channel. */
const hasChannels = (type) => route(type).channels.some(isRef)

/** A console line and the same text in the channels. Doesn't wait for the posts. */
function log(type, text, { level = 'info', guild } = {}) {
    toConsole(type, text, level)
    if (hasChannels(type)) post(type, text, guild ?? server()).catch(() => {})
}
log.warn = (type, text, opts = {}) => log(type, text, { ...opts, level: 'warn' })
log.console = toConsole
log.post = post
log.route = route
log.hasChannels = hasChannels
log.setClient = setClient
log.isRef = isRef
log.AUTO = AUTO

module.exports = log
