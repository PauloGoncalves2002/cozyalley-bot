const mongoose = require('mongoose')
const { SnowflakeUtil, PermissionFlagsBits, ChannelType } = require('discord.js')
const config = require('../config')
const { startOfDay } = require('./ranks')
const { TIME_ZONE } = require('./xpRules')
const log = require('./logRoutes')

// Activity from before the XP event log, read back from Discord itself, for the timeline in the
// web panel's statistics (lib/timeline.js). Nothing here changes anyone's XP or rank.
//
//  - Messages: every channel's (and thread's) history, counted per member per day.
//  - Time in calls: rebuilt from the call log channel (one embed per join, leave or move).
//  - Joins and leaves: from the joins & leaves log channel, so the timeline can show how many
//    were in the server at any time. From the moment this runs, joins and leaves are also
//    recorded as they happen (recordMemberEvent), so the log is only read up to then.
//
// Messages and calls are read only up to when the XP event log started: after that xpDaily has
// them. The import runs in the background, a few channels at a time, one page each, and saves where it is,
// so after a restart it carries on instead of starting again.
//
// For the yearly recap (lib/recap.js) it also keeps, per member per day, the messages per channel
// (`ch`, see recapChannel) and per hour of the day (`h`, server time), and every stretch someone
// spent in a call channel (historyCalls), so who was in a call with whom can be worked out.
// An import made before these were kept (IMPORT_VERSION) is redone: see run().
//
// Collections: historyActivity { u, day, messages, callMs, ch: { key: n }, h: { hour: n } },
// historyMembers { u, at, kind }, historyCalls { u, from, to, where, s }, historyMeta (the
// import's progress).

const META_ID = 'import'
const DAY = 86_400_000
const MAX_SESSION = 12 * 3_600_000 // longer: a leave was missed (bot offline), so not counted
const SNOWFLAKE = /\d{17,20}/
const PARALLEL = 3 // channels read at the same time
const IMPORT_VERSION = 2 // 2: messages per channel and hour, call stretches (for the yearly recap)

const hourFormat = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, hour: 'numeric', hourCycle: 'h23' })
/** The hour of the day (0-23) of a time, in the server's time zone. */
const serverHour = (time) => Number(hourFormat.format(new Date(time))) % 24

/**
 * The channel a message counts for in the recap's "channels you wrote in the most": a thread
 * counts as its channel, and the chats of all calls (the calls category) as one, "callChat".
 * `channelId` is where the message was; `parentId` that channel's parent (a category, or the
 * channel a thread is in); `parentIsCategory` says which. `parentParentId`: the parent's parent.
 */
function recapChannel(channelId, parentId, { parentIsCategory = true, parentParentId = null } = {}) {
    const calls = config.categories.calls
    if (parentId && !parentIsCategory) return parentParentId === calls ? 'callChat' : parentId // a thread
    return parentId && parentId === calls ? 'callChat' : channelId
}

const db = () => {
    if (mongoose.connection.readyState !== 1) throw new Error('The database is not connected')
    return mongoose.connection.db
}
const coll = (name) => db().collection(name)

let running = null
let progress = null // what the running import is doing now, for the panel

// ---- Parsing the log channels (pure, tested) ------------------------------------------------

/** A call log message as { u, at, what: 'join' | 'leave' | 'move' }, or null. */
function parseCallLog(message) {
    const embed = message.embeds?.[0]
    if (!embed) return null
    const fields = embed.fields ?? []
    const field = (name) => fields.find((f) => f.name?.replace(/\s/g, '').toLowerCase().startsWith(name))?.value ?? ''
    const u = field('who').match(/\((\d{17,20})\)/)?.[1] ?? field('who').match(SNOWFLAKE)?.[0]
    const text = field('what').toLowerCase()
    const what = text.includes('joined') ? 'join' : text.includes('left') ? 'leave' : text.includes('changed') ? 'move' : null
    if (!u || !what) return null
    // the call's name: "Where:" for a join or leave, "Where (new):" for a move
    const exact = (name) => fields.find((f) => f.name?.replace(/\s/g, '').toLowerCase() === name)?.value?.trim() || null
    const where = what === 'move' ? exact('where(new):') : exact('where:')
    return { u, at: message.createdTimestamp, what, ...(where && { where }) }
}

/** A joins & leaves log message as { u, at, kind: 'join' | 'return' | 'leave', tag }, or null. */
function parseMemberLog(message) {
    const embed = message.embeds?.[0]
    const title = embed?.title?.toLowerCase() ?? ''
    const kind = title.includes('returned') ? 'return' : title.includes('joined') ? 'join' : title.includes('left') ? 'leave' : null
    const field = embed?.fields?.find((f) => /^\d{17,20}$/.test(f.value?.trim() ?? ''))
    const u = field?.value.trim()
    if (!kind || !u) return null
    // the field's name is the account's tag at the time (e.g. "name#1234"): its name if it's gone now
    return { u, at: message.createdTimestamp, kind, tag: field.name?.trim() || null }
}

/**
 * Time in calls per member per day from call log events (any order). A session starts at a join
 * (or a move with none open) and ends at a leave; sessions over MAX_SESSION are dropped, and
 * everything is cut at `until`. Returns Map "id|day time" -> ms.
 */
function callTime(events, until = Infinity) {
    const out = new Map()
    const add = (u, from, to) => {
        to = Math.min(to, until)
        for (let t = from; t < to; ) {
            const day = startOfDay(new Date(t)).getTime()
            const end = Math.min(to, day + DAY)
            const key = `${u}|${day}`
            out.set(key, (out.get(key) ?? 0) + end - t)
            t = end
        }
    }
    const open = new Map()
    for (const e of [...events].sort((a, b) => a.at - b.at)) {
        const start = open.get(e.u)
        if (e.what === 'leave') {
            if (start !== undefined && e.at - start <= MAX_SESSION) add(e.u, start, e.at)
            open.delete(e.u)
        } else if (start === undefined) open.set(e.u, e.at)
    }
    return out
}

/**
 * The stretches each member spent in a call channel, from call log events (any order): a join
 * starts one, a move ends it and starts the next (in the new channel), a leave ends it. A whole
 * session (join to leave) longer than MAX_SESSION is dropped, like in callTime, and everything is
 * cut at `until`. Returns [{ u, from, to, where, s }], `s` being when the session started.
 */
function callStretches(events, until = Infinity) {
    const out = []
    const open = new Map() // u -> { s, from, where, parts: [] }
    const close = (u, at) => {
        const session = open.get(u)
        open.delete(u)
        if (!session) return
        session.parts.push({ u, from: session.from, to: at, where: session.where, s: session.s })
        if (at - session.s > MAX_SESSION) return
        for (const part of session.parts) {
            const to = Math.min(part.to, until)
            if (to > part.from) out.push({ ...part, to })
        }
    }
    for (const e of [...events].sort((a, b) => a.at - b.at)) {
        const session = open.get(e.u)
        if (e.what === 'leave') close(e.u, e.at)
        else if (!session) open.set(e.u, { s: e.at, from: e.at, where: e.where ?? null, parts: [] })
        else if (e.what === 'move') {
            session.parts.push({ u: e.u, from: session.from, to: e.at, where: session.where, s: session.s })
            Object.assign(session, { from: e.at, where: e.where ?? null })
        }
    }
    return out
}

/** The earliest event's time, or null (a loop: a log can have more events than Math.min takes). */
const firstAt = (events) => events.reduce((min, e) => (min === null || e.at < min ? e.at : min), null)

// ---- The import ---------------------------------------------------------------------------

async function readMeta() {
    return (await coll('historyMeta').findOne({ _id: META_ID })) ?? null
}
const saveMeta = (set) => coll('historyMeta').updateOne({ _id: META_ID }, { $set: set }, { upsert: true })

/** Every channel and thread whose history the bot can read. */
async function readableChannels(guild) {
    const me = guild.members.me
    const canRead = (ch) => {
        const perms = me && ch.permissionsFor(me)
        return perms?.has(PermissionFlagsBits.ViewChannel) && perms.has(PermissionFlagsBits.ReadMessageHistory)
    }
    const list = []
    const seen = new Set()
    const push = (ch) => {
        if (seen.has(ch.id) || !ch.isTextBased?.() || !canRead(ch)) return
        seen.add(ch.id)
        list.push(ch)
    }
    for (const ch of guild.channels.cache.values()) {
        if (!ch.isThread?.()) push(ch)
        if (!ch.threads || !canRead(ch)) continue
        for (const type of ['public', 'private']) {
            let before
            for (;;) {
                const page = await ch.threads.fetchArchived({ type, before, limit: 100 }).catch(() => null)
                if (!page?.threads.size) break
                page.threads.forEach(push)
                if (!page.hasMore) break
                before = page.threads.last()
            }
        }
    }
    const active = await guild.channels.fetchActiveThreads().catch(() => null)
    active?.threads.forEach(push)
    return list
}

/** Pages of a channel's messages, newest first, from `before` back to the start. */
async function* pages(channel, before) {
    for (;;) {
        const batch = await channel.messages.fetch({ limit: 100, before, cache: false })
        if (!batch.size) return
        before = batch.last().id
        yield { batch, oldest: before, last: batch.size < 100 }
        if (batch.size < 100) return
    }
}

/** The recap channel key (recapChannel) of a Discord channel. */
function recapChannelOf(channel) {
    const parent = channel.parent ?? null
    const parentIsCategory = !channel.isThread?.() || parent?.type === ChannelType.GuildCategory
    return recapChannel(channel.id, channel.parentId ?? null, { parentIsCategory, parentParentId: parent?.parentId ?? null })
}

async function importMessages(channel, state, cutoff) {
    const activity = coll('historyActivity')
    const chKey = `ch.${recapChannelOf(channel)}`
    for await (const { batch, oldest, last } of pages(channel, state.oldest ?? SnowflakeUtil.generate({ timestamp: cutoff }).toString())) {
        const counts = new Map() // "u|day" -> { messages, [ch.key]: n, h.N: n }
        for (const m of batch.values()) {
            if (m.author?.bot || m.webhookId || m.system) continue
            const key = `${m.author.id}|${startOfDay(new Date(m.createdTimestamp)).getTime()}`
            const inc = counts.get(key) ?? { messages: 0, [chKey]: 0 }
            inc.messages++
            inc[chKey]++
            const hour = `h.${serverHour(m.createdTimestamp)}`
            inc[hour] = (inc[hour] ?? 0) + 1
            counts.set(key, inc)
        }
        const ops = [...counts].map(([key, inc]) => {
            const [u, day] = key.split('|')
            return { updateOne: { filter: { u, day: new Date(Number(day)) }, update: { $inc: inc }, upsert: true } }
        })
        if (ops.length) await activity.bulkWrite(ops, { ordered: false })
        state.oldest = oldest
        state.messages += [...counts.values()].reduce((a, b) => a + b.messages, 0)
        state.done = last
        progress.messages += batch.size
        progress.oldest = Math.min(progress.oldest ?? Infinity, batch.last().createdTimestamp)
        await saveMeta({ [`channels.${channel.id}`]: state })
    }
    state.done = true
    await saveMeta({ [`channels.${channel.id}`]: state })
}

/** A log channel is read whole and written at the end, so an interrupted read just starts again. */
async function readLog(channel, parse, until) {
    const out = []
    for await (const { batch } of pages(channel, SnowflakeUtil.generate({ timestamp: until }).toString())) {
        for (const m of batch.values()) {
            const e = parse(m)
            if (e) out.push(e)
        }
        progress.messages += batch.size
    }
    return out
}

async function importCallLog(channel, state, cutoff) {
    const events = await readLog(channel, parseCallLog, cutoff)
    const ops = [...callTime(events, cutoff)].map(([key, ms]) => {
        const [u, day] = key.split('|')
        return { updateOne: { filter: { u, day: new Date(Number(day)) }, update: { $set: { callMs: ms } }, upsert: true } }
    })
    for (let i = 0; i < ops.length; i += 1000) await coll('historyActivity').bulkWrite(ops.slice(i, i + 1000), { ordered: false })
    const stretches = callStretches(events, cutoff).map((c) => ({ ...c, from: new Date(c.from), to: new Date(c.to), s: new Date(c.s) }))
    await coll('historyCalls').deleteMany({})
    for (let i = 0; i < stretches.length; i += 1000) await coll('historyCalls').insertMany(stretches.slice(i, i + 1000))
    Object.assign(state, { done: true, events: events.length, first: firstAt(events) })
    await saveMeta({ [`channels.${channel.id}`]: state, callsFrom: state.first })
}

async function importMemberLog(channel, state, liveSince) {
    const events = await readLog(channel, parseMemberLog, liveSince)
    const members = coll('historyMembers')
    await members.deleteMany({ live: { $ne: true } })
    const docs = events.map((e) => ({ u: e.u, at: new Date(e.at), kind: e.kind, ...(e.tag && { tag: e.tag }) }))
    for (let i = 0; i < docs.length; i += 1000) await members.insertMany(docs.slice(i, i + 1000))
    Object.assign(state, { done: true, events: events.length, first: firstAt(events) })
    await saveMeta({ [`channels.${channel.id}`]: state, membersFrom: state.first })
}

async function run(client) {
    const guild = client.guilds.cache.get(config.roles.everyone) // the @everyone role has the server's ID
    if (!guild) throw new Error('Server not found')
    const xpMeta = await coll('xpMeta').findOne({ _id: 'xp' })
    let meta = await readMeta()
    if (meta?.channels && meta.version !== IMPORT_VERSION) {
        // Imported before messages per channel and hour, and call stretches, were kept: read the
        // messages and the call log again (the joins & leaves log is kept as it is)
        log('system', `History import: redoing the import from Discord (version ${meta.version ?? 1} -> ${IMPORT_VERSION}, for the yearly recap)`)
        const keep = Object.fromEntries(Object.entries(meta.channels).filter(([id]) => log.route('memberJoin').channels.includes(id)))
        await coll('historyActivity').updateMany({}, { $unset: { messages: '', ch: '', h: '' } })
        await coll('historyActivity').deleteMany({ callMs: { $in: [null, 0] } })
        await coll('historyMeta').updateOne({ _id: META_ID }, { $set: { channels: keep, finishedAt: null } })
        meta = await readMeta()
    }
    await saveMeta({ version: IMPORT_VERSION })
    const cutoff = meta?.cutoff ?? xpMeta?.logStart?.getTime() ?? Date.now()
    const liveSince = meta?.liveSince ?? Date.now()
    await saveMeta({ cutoff, liveSince, startedAt: meta?.startedAt ?? new Date(), finishedAt: null, error: null })
    meta = await readMeta()

    progress = { channel: null, done: 0, total: 0, messages: 0, oldest: null }
    const channels = await readableChannels(guild)
    progress.total = channels.length
    log('system', `History import: reading ${channels.length} channels (messages and calls before ${new Date(cutoff).toISOString()})`)
    const reading = new Set()
    const readOne = async (channel) => {
        const state = meta.channels?.[channel.id] ?? { name: channel.name, oldest: null, done: false, messages: 0 }
        if (!state.done) {
            reading.add(channel.name)
            progress.channel = [...reading].join(', #')
            try {
                if (log.route('voiceMove').channels.includes(channel.id)) await importCallLog(channel, state, cutoff)
                else if (log.route('memberJoin').channels.includes(channel.id)) await importMemberLog(channel, state, liveSince)
                else await importMessages(channel, state, cutoff)
            } catch (err) {
                // one channel failing (e.g. no access after all) shouldn't stop the rest
                log.warn('warnings', `History import: #${channel.name}: ${err.message}`)
                await saveMeta({ [`channels.${channel.id}`]: { ...state, done: true, error: err.message } })
            }
            reading.delete(channel.name)
            progress.channel = [...reading].join(', #') || null
        }
        progress.done++
    }
    // Discord limits reading messages per channel, so a few channels at once go that much faster
    const queue = [...channels]
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
        while (queue.length) await readOne(queue.shift())
    }))
    await saveMeta({ finishedAt: new Date() })
    const first = await coll('historyActivity').find({ messages: { $gt: 0 } }).sort({ day: 1 }).limit(1).next()
    await saveMeta({ messagesFrom: first?.day?.getTime() ?? null })
    log('system', `History import: done, ${progress.messages} messages read`)
    for (const listener of onFinish) listener()
}

const onFinish = new Set() // called when an import finishes (the recap drops its cache)

/** Whether an import was finished before, but without what the current version keeps (see run()). */
async function outdated() {
    const meta = await readMeta()
    return Boolean(meta?.finishedAt && meta.version !== IMPORT_VERSION)
}

/** Starts the import in the background (or does nothing if it's running). */
function start(client) {
    if (running) return false
    running = run(client)
        .catch(async (err) => {
            console.error('History import failed:', err)
            await saveMeta({ error: err.message }).catch(() => {})
        })
        .finally(() => {
            running = null
            progress = null
        })
    return true
}

async function status() {
    const meta = await readMeta()
    const channels = Object.values(meta?.channels ?? {})
    return {
        running: Boolean(running),
        progress,
        startedAt: meta?.startedAt ?? null,
        finishedAt: meta?.finishedAt ?? null,
        error: meta?.error ?? null,
        cutoff: meta?.cutoff ?? null,
        channelsDone: channels.filter((c) => c.done).length,
        messages: channels.reduce((a, c) => a + (c.messages || 0), 0),
        failed: channels.filter((c) => c.error).map((c) => c.name),
    }
}

/** What the timeline needs: the imported activity and member events, and how far they go. */
async function forTimeline() {
    let meta
    try {
        meta = await readMeta()
    } catch {
        return null
    }
    if (!meta) return null
    const [activity, members] = await Promise.all([
        coll('historyActivity').find({}, { projection: { _id: 0 } }).toArray(),
        coll('historyMembers').find({}, { projection: { _id: 0, u: 1, at: 1, kind: 1 } }).toArray(),
    ])
    return {
        activity,
        members,
        complete: Boolean(meta.finishedAt),
        messagesFrom: meta.finishedAt ? meta.messagesFrom ?? null : null,
        callsFrom: meta.callsFrom ?? null,
        membersFrom: meta.membersFrom ?? null,
        cutoff: meta.cutoff ?? null,
    }
}

/** Called by the join/leave features, once an import has set liveSince (before that the log has it). */
async function recordMemberEvent(u, kind, tag = null) {
    try {
        const meta = await readMeta()
        if (!meta?.liveSince) return
        await coll('historyMembers').insertOne({ u, at: new Date(), kind, live: true, ...(tag && { tag }) })
    } catch (err) {
        log.warn('warnings', `History: could not record a member event: ${err.message}`)
    }
}

module.exports = {
    start,
    status,
    outdated,
    onFinish,
    forTimeline,
    recordMemberEvent,
    parseCallLog,
    parseMemberLog,
    callTime,
    callStretches,
    recapChannel,
    serverHour,
    MAX_SESSION,
    IMPORT_VERSION,
}
