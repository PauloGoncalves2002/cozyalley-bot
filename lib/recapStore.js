const mongoose = require('mongoose')
const { ChannelType } = require('discord.js')
const config = require('../config')
const rules = require('./xpRules')
const history = require('./history')
const { usersById } = require('./memberMerge')
const { buildYear, yearStart, yearEnd } = require('./recap')

// Reads what the yearly recap needs from the database and keeps each year's recaps in memory for
// a while (lib/recap.js does the working out). Used by the web panel, /recap and the recap DM.

const CURRENT_TTL = 10 * 60_000 // the year still going on changes all the time
const PAST_TTL = 6 * 3_600_000
const parts = new Intl.DateTimeFormat('en-US', { timeZone: rules.TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' })

let client = null
const cache = new Map() // year -> { at, promise }
history.onFinish.add(() => cache.clear())

const db = () => {
    if (mongoose.connection.readyState !== 1) throw new Error('The database is not connected')
    return mongoose.connection.db
}
const coll = (name) => db().collection(name)

/** The Discord client, to know which channels are threads and what they're called. */
function setClient(c) {
    client = c
}

const guild = () => client?.guilds.cache.get(config.roles.everyone) ?? null // the @everyone role has the server's ID

/** Year, month, day and hour now in the server's time zone. */
function serverNow(now = new Date()) {
    const p = Object.fromEntries(parts.formatToParts(now).map((x) => [x.type, Number(x.value)]))
    return { year: p.year, month: p.month, day: p.day, hour: p.hour % 24 }
}

/** Whether members can see `year`'s recap: past years always, this one from config.recap.openDay/openHour of December. */
function isOpen(year, now = new Date()) {
    const t = serverNow(now)
    if (year < t.year) return true
    if (year > t.year) return false
    const { openDay = 31, openHour = 20 } = config.recap
    return t.month === 12 && (t.day > openDay || (t.day === openDay && t.hour >= openHour))
}

/** The recap channel key of a message event (see lib/history.js recapChannel). */
function channelOf(ch, cat) {
    const parent = cat ? guild()?.channels.cache.get(cat) : null
    if (parent && parent.type !== ChannelType.GuildCategory) return history.recapChannel(ch, cat, { parentIsCategory: false, parentParentId: parent.parentId })
    return history.recapChannel(ch, cat)
}

/** The XP key (mainChat, callChat, others...) of a recap channel key, for the XP estimate. */
function xpKeyOf(key) {
    if (key === 'callChat') return 'callChat'
    const channel = guild()?.channels.cache.get(key)
    return rules.channelXp(key, channel?.parentId ?? null).key
}

/** What a recap channel key is called: "#name", or the call chats. */
function channelName(key) {
    if (key === 'callChat') return 'Chat das calls'
    const channel = guild()?.channels.cache.get(key)
    return channel ? `#${channel.name}` : '#canal-apagado'
}

async function load(year) {
    const from = new Date(yearStart(year))
    const to = new Date(yearEnd(year))
    const inYear = { $gte: from, $lt: to }
    const [meta, users, events, daily, activity, stretches, awards, rankChanges, legacy] = await Promise.all([
        coll('xpMeta').findOne({ _id: 'xp' }),
        coll('users').find({}, { projection: { _id: 0, discordId: 1, accFrom: 1, invitedById: 1, firstJoin: 1, rank: 1 } }).toArray(),
        coll('xpevents').find({ at: inYear }, { projection: { _id: 0, u: 1, t: 1, at: 1, ch: 1, cat: 1, ms: 1, w: 1 } }).toArray(),
        coll('xpDaily').find({ day: inYear }, { projection: { _id: 0, u: 1, day: 1, chat: 1, call: 1, daily: 1 } }).toArray(),
        coll('historyActivity').find({ day: inYear }, { projection: { _id: 0 } }).toArray(),
        coll('historyCalls').find({ from: { $lt: to }, to: { $gt: from } }, { projection: { _id: 0 } }).toArray(),
        coll('awards').find({ timestamp: inYear }, { projection: { _id: 0, discordId: 1, xp: 1, timestamp: 1 } }).toArray(),
        coll('rankChanges').find({ at: inYear }, { projection: { _id: 0 } }).toArray(),
        coll('xpLegacy').find({}, { projection: { _id: 0 } }).toArray(),
    ])
    const recaps = buildYear(year, {
        users: [...usersById(users).values()],
        events,
        daily,
        history: activity,
        stretches,
        awards,
        rankChanges,
        legacy,
        logStart: meta?.logStart ?? null,
        channelOf,
        xpKeyOf,
    })
    return { recaps, builtAt: Date.now() }
}

/** Every member's recap of `year`: Map id -> recap. */
async function year(y) {
    const ttl = y >= serverNow().year ? CURRENT_TTL : PAST_TTL
    const hit = cache.get(y)
    if (hit && Date.now() - hit.at < ttl) return (await hit.promise).recaps
    const promise = load(y)
    cache.set(y, { at: Date.now(), promise })
    promise.catch(() => cache.delete(y))
    return (await promise).recaps
}

/** The first year with any activity on record (imported history or the event log). */
async function firstYear() {
    const [activity, event] = await Promise.all([
        coll('historyActivity').find({}, { projection: { day: 1 } }).sort({ day: 1 }).limit(1).next(),
        coll('xpevents').find({}, { projection: { at: 1 } }).sort({ at: 1 }).limit(1).next(),
    ])
    const times = [activity?.day, event?.at].filter(Boolean).map((d) => new Date(d).getUTCFullYear())
    return times.length ? Math.min(...times) : serverNow().year
}

/** The member's main account (a secondary account's recap is its main account's). */
async function mainId(id) {
    const user = await coll('users').findOne({ discordId: id }, { projection: { accFrom: 1 } })
    return user?.accFrom || id
}

/**
 * The years with a recap for the member, newest first: [{ year, open }]. `all`: also the current
 * year before it opens (mods, to preview it).
 */
async function yearsOf(id, { all = false, now = new Date() } = {}) {
    const main = await mainId(id)
    const out = []
    for (let y = serverNow(now).year; y >= (await firstYear()); y--) {
        const open = isOpen(y, now)
        if (!open && !all) continue
        if ((await year(y)).has(main)) out.push({ year: y, open })
    }
    return out
}

/** One member's recap of one year, or null. */
async function recapOf(id, y) {
    return (await year(y)).get(await mainId(id)) ?? null
}

/**
 * The address of the recap page, or null when it isn't known: the recap's own address
 * (RECAP_HOST, e.g. recap.cozyalley.net) when there is one, else the panel's /recap.
 */
function panelUrl(y) {
    const hash = `#/recap${y ? `/${y}` : ''}`
    const host = process.env.RECAP_HOST?.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
    if (host) return `https://${host}/${hash}`
    const explicit = process.env.WEB_PUBLIC_URL?.trim()
    let base = explicit || null
    if (!base && process.env.DISCORD_REDIRECT_URI) {
        try {
            base = new URL(process.env.DISCORD_REDIRECT_URI).origin
        } catch {}
    }
    return base ? `${base.replace(/\/+$/, '')}/recap${hash}` : null
}

module.exports = { setClient, serverNow, isOpen, year, yearsOf, recapOf, mainId, channelName, panelUrl, clear: () => cache.clear() }
