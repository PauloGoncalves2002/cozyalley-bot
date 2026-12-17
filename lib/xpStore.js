const User = require('../models/user-schema')
const UserXp = require('../models/userXp-schema')
const Award = require('../models/award-schema')
const Warn = require('../models/warn-schema')
const XpEvent = require('../models/xpEvent-schema')
const XpDaily = require('../models/xpDaily-schema')
const XpLegacy = require('../models/xpLegacy-schema')
const XpMeta = require('../models/xpMeta-schema')
const XpSnapshot = require('../models/xpSnapshot-schema')
const rules = require('./xpRules')
const { computeXp, computeAll } = require('./xpGraph')
const { startOfDay } = require('./ranks')
const { num, mergeUserXps, usersById } = require('./memberMerge')
const log = require('./logRoutes')

// Where every member's XP lives.
//
//  - xpEvents: what happened (a message in a channel, time in a call, a !daily), never the XP.
//  - xpDaily: the XP of each member per day, worked out from the events with the current rules
//    (lib/xpRules.js). Each new event adds to it at once. When the rules change it is rebuilt
//    from the events, and so are the XP snapshots the rank requirements use, so a rule change
//    also applies to the past.
//  - xpLegacy: the totals from before the event log started (only totals were kept then).
//  - In memory: every member's own XP, plus awards, warns, invites and secondary accounts, so
//    commands work out anyone's XP without touching the database.
//
// Awards, warns, invites and secondary accounts are read again from the database at most every
// META_TTL, or at once after a command changes them (invalidate()).

const META_ID = 'xp'
const META_TTL = 30_000
const VERSION_CHECK_MS = 60_000 // XP settings can be changed in the web panel without a restart
const BATCH = 1000

const state = {
    own: new Map(), // id -> { chat: { key: xp }, n: { key: count }, call, callMs, daily, dailyN, games }
    meta: null, // { awards, warns, invited, alts, users }
    metaAt: 0,
    metaLoading: null,
    logStart: null,
}

let markReady
let ready = new Promise((resolve) => (markReady = resolve))

// Writes wait while the store is being rebuilt or reloaded, so none is lost or counted twice
let gate = Promise.resolve()
let inFlight = 0
let idle = null

/** Waits until no rebuild or reload is running. */
async function settled() {
    for (;;) {
        const current = gate
        await current
        if (current === gate) return
    }
}

async function enter() {
    await settled()
    inFlight++
}

function leave() {
    inFlight--
    if (inFlight === 0 && idle) {
        idle.resolve()
        idle = null
    }
}

/** Runs `fn` with no writes running or starting. */
async function exclusive(fn) {
    let release
    const previous = gate
    gate = new Promise((resolve) => (release = resolve))
    await previous
    if (inFlight > 0) {
        idle ??= Promise.withResolvers()
        await idle.promise
    }
    try {
        return await fn()
    } finally {
        release()
    }
}

// --- Own XP ---------------------------------------------------------------------------------

const emptyOwn = () => ({ chat: {}, n: {}, call: 0, callMs: 0, daily: 0, dailyN: 0, games: 0 })

/** Adds a day's (or an event's) XP to `own`. */
function addInto(own, doc) {
    for (const [key, xp] of Object.entries(doc.chat ?? {})) own.chat[key] = (own.chat[key] || 0) + xp
    for (const [key, n] of Object.entries(doc.n ?? {})) own.n[key] = (own.n[key] || 0) + n
    own.call += doc.call || 0
    own.callMs += doc.callMs || 0
    own.daily += doc.daily || 0
    own.dailyN += doc.dailyN || 0
    own.games = (own.games || 0) + (doc.games || 0)
}

const ownOf = (map, id) => {
    if (!map.has(id)) map.set(id, emptyOwn())
    return map.get(id)
}

/** Every member's own XP from before the log (xpLegacy), under the current rules. */
async function legacyOwn() {
    const own = new Map()
    for await (const legacy of XpLegacy.find({}).lean().cursor()) addInto(ownOf(own, legacy.u), rules.legacyXp(legacy))
    return own
}

async function loadOwn() {
    const own = await legacyOwn()
    for await (const doc of XpDaily.find({}).lean().cursor()) addInto(ownOf(own, doc.u), doc)
    state.own = own
}

// --- Awards, warns, invites, secondary accounts --------------------------------------------

const sumBy = (Model) => Model.aggregate([{ $group: { _id: '$discordId', xp: { $sum: '$xp' } } }])

const relations = rules.relations

async function loadMeta() {
    const [found, awards, warns] = await Promise.all([
        User.find({}, { discordId: 1, invitedById: 1, accFrom: 1, rank: 1, firstJoin: 1 }).lean(),
        sumBy(Award),
        sumBy(Warn),
    ])
    state.meta = {
        users: usersById(found),
        awards: new Map(awards.map((a) => [a._id, a.xp])),
        warns: new Map(warns.map((w) => [w._id, w.xp])),
        ...relations(found),
    }
    state.metaAt = Date.now()
}

async function freshMeta() {
    if (state.meta && Date.now() - state.metaAt < META_TTL) return state.meta
    state.metaLoading ??= loadMeta().finally(() => (state.metaLoading = null))
    await state.metaLoading
    return state.meta
}

/** Reads awards, warns, invites and secondary accounts again on the next request (after a command changed them). */
function invalidate() {
    state.metaAt = 0
}

const graphData = (meta) => ({ own: state.own, awards: meta.awards, warns: meta.warns, invited: meta.invited, alts: meta.alts })

// --- Reading ---------------------------------------------------------------------------------

/** A member's XP: totals by category, including invites and secondary accounts (see lib/xpGraph.js). */
async function getXp(discordId) {
    await ready
    await settled() // not while the XP is being worked out again
    return computeXp(discordId, graphData(await freshMeta()))
}

/** The XP of many members at once (Map id -> XP). */
async function getAllXp(ids) {
    await ready
    await settled() // not while the XP is being worked out again
    return computeAll(ids, graphData(await freshMeta()))
}

/** A member's own XP: chat XP and messages per channel key, call time... (no invites or secondary accounts). */
async function getOwnXp(discordId) {
    await ready
    await settled() // not while the XP is being worked out again
    return structuredClone(state.own.get(discordId) ?? emptyOwn())
}

/** The members the store knows, with their survey and account details. */
async function getUsers() {
    await ready
    await settled() // not while the XP is being worked out again
    return (await freshMeta()).users
}

/**
 * Invites as the XP sees them: who invited the member (for a main account, of all its accounts;
 * the server owner when nobody did) and the members they invited that count.
 */
async function getInvites(id) {
    await ready
    await settled()
    const meta = await freshMeta()
    return { inviter: meta.inviterOf.get(id) ?? rules.groupInviter([{ discordId: id }]), invited: meta.invited.get(id) ?? [] }
}

// --- Writing ---------------------------------------------------------------------------------

/** The XP an event is worth and what it adds to the member's day. `ctx`: { firstJoin, birthday, last }. */
function worth(event, ctx = {}) {
    const who = { at: event.at, firstJoin: ctx.firstJoin, birthday: ctx.birthday, sup: event.sup, rk: event.rk, rs: event.rs }
    if (event.t === 'msg') {
        const { key, base } = rules.channelXp(event.ch, event.cat)
        // A slash command counts as a message in the statistics, without XP and without moving the
        // time of the last message (so it doesn't lower the XP of the next real one)
        if (event.sl) return { xp: 0, add: { n: { [key]: 1 } } }
        const xp = rules.messageXp({ ...who, base, last: ctx.last })
        return { xp, key, add: { chat: { [key]: xp }, n: { [key]: 1 } } }
    }
    if (event.t === 'call') {
        const xp = rules.callXp({ ...who, ms: event.ms, people: event.people, away: event.away })
        return { xp, add: { call: xp, callMs: event.ms } }
    }
    if (event.t === 'daily') {
        const xp = rules.dailyXp(who)
        return { xp, add: { daily: xp, dailyN: 1 } }
    }
    if (event.t === 'game') {
        const xp = rules.gameXp(event)
        return { xp, add: { games: xp } }
    }
    throw new Error(`Unknown XP event type "${event.t}"`)
}

/** The $inc for a day's xpDaily document. */
function incOf(add) {
    const inc = {}
    for (const [key, xp] of Object.entries(add.chat ?? {})) inc[`chat.${key}`] = xp
    for (const [key, n] of Object.entries(add.n ?? {})) inc[`n.${key}`] = n
    for (const field of ['call', 'callMs', 'daily', 'dailyN', 'games']) if (add[field]) inc[field] = add[field]
    return inc
}

/**
 * Saves an event and adds its XP. `event`: { u, t: 'msg' | 'call' | 'daily' | 'game', at, sup?, rk?, rs?, ...details }
 * (a 'msg' with `sl: true` is a slash command: a message in the statistics, with no XP)
 * (`sup: true`: a supporter at the time, see lib/xp.js isSupporter; `rk`, `rs`: their rank and
 * rank streak in days at the time, see lib/xp.js rankStreakOf); `ctx`: { firstJoin, birthday,
 * last } (when the member joined, their birthday, and for a message when their previous one in the
 * same channel key was). Returns the XP it was worth.
 */
async function record(event, ctx = {}) {
    await ready
    await enter()
    try {
        const { xp, add } = worth(event, ctx)
        await XpEvent.collection.insertOne({ ...event })
        await XpDaily.collection.updateOne({ u: event.u, day: startOfDay(event.at) }, { $inc: incOf(add) }, { upsert: true })
        addInto(ownOf(state.own, event.u), add)
        return xp
    } finally {
        leave()
    }
}

// --- Switching to the event log --------------------------------------------------------------

const NOT_CHAT = new Set(['callXp', 'dailyXp'])

/** The legacy document of a member, from their old userXps totals. */
function legacyFrom(userXp, at) {
    const chat = {}
    for (const [field, value] of Object.entries(userXp)) {
        const xp = num(value)
        if (!field.endsWith('Xp') || NOT_CHAT.has(field) || xp === null) continue
        const key = field.slice(0, -2)
        chat[key] = { xp, n: num(userXp[`${key}N`]) ?? 0, base: rules.keyBase(key), last: userXp[`${key}Last`] ?? null }
    }
    const dailyXp = num(userXp.dailyXp) ?? 0
    return {
        u: userXp.discordId,
        at,
        chat,
        call: { xp: num(userXp.callXp) ?? 0, ms: num(userXp.callM) ?? 0, rate: rules.CALL_XP_PER_MS },
        daily: { xp: dailyXp, n: Math.round(dailyXp / rules.DAILY_XP), amount: rules.DAILY_XP },
    }
}

/** First start with the event log: the old totals become the members' legacy XP. */
async function migrate() {
    const at = new Date()
    const docs = mergeUserXps(await UserXp.find({}).lean()).map((userXp) => legacyFrom(userXp, at))
    await XpLegacy.deleteMany({})
    for (let i = 0; i < docs.length; i += BATCH) await XpLegacy.collection.insertMany(docs.slice(i, i + BATCH))
    await XpMeta.updateOne({ _id: META_ID }, { logStart: at, rulesVersion: rules.rulesVersion(), builtAt: at }, { upsert: true })
    log('system', `XP store: started the event log, ${docs.length} members' totals kept as legacy XP`)
}

// --- Rebuilding after a rule change ----------------------------------------------------------

/** Replays every event with the current rules into a new xpDaily. */
async function rebuildDaily() {
    const db = XpDaily.db.db
    const [users, legacies] = await Promise.all([
        User.find({}, { _id: 0, discordId: 1, firstJoin: 1, birthday: 1 }).lean(),
        XpLegacy.find({}, { u: 1, chat: 1 }).lean(),
    ])
    const byId = usersById(users)
    const firstJoin = new Map([...byId].map(([id, u]) => [id, u.firstJoin]))
    const birthday = new Map([...byId].map(([id, u]) => [id, u.birthday]))
    const lastFromLegacy = new Map(legacies.map((l) => [l.u, Object.fromEntries(Object.entries(l.chat ?? {}).map(([key, c]) => [key, c.last]))]))

    const temp = db.collection('xpDaily_rebuild')
    await temp.drop().catch(() => null) // left over from an interrupted rebuild, or not there
    let buffer = []
    let count = 0
    const flush = async () => {
        if (buffer.length) await temp.insertMany(buffer)
        count += buffer.length
        buffer = []
    }

    let current = null
    let last = {}
    let days = new Map()
    const endMember = async () => {
        for (const [time, add] of days) buffer.push({ u: current, day: new Date(time), ...add })
        if (buffer.length >= BATCH) await flush()
    }
    let events = 0
    for await (const event of XpEvent.collection.find({}).sort({ u: 1, at: 1 })) {
        events++
        if (event.u !== current) {
            if (current) await endMember()
            current = event.u
            last = { ...(lastFromLegacy.get(current) ?? {}) }
            days = new Map()
        }
        const { key, add } = worth(event, { firstJoin: firstJoin.get(event.u), birthday: birthday.get(event.u), last: event.t === 'msg' ? last[rules.channelXp(event.ch, event.cat).key] : undefined })
        if (key) last[key] = event.at
        const day = startOfDay(event.at).getTime()
        if (!days.has(day)) days.set(day, emptyOwn())
        addInto(days.get(day), add)
    }
    if (current) await endMember()
    await flush()

    if (count) {
        await temp.createIndex({ u: 1, day: 1 }, { unique: true })
        await temp.rename(XpDaily.collection.collectionName, { dropTarget: true })
    } else {
        await temp.drop().catch(() => null)
        await XpDaily.deleteMany({})
    }
    return { events, days: count }
}

/** Running totals (own XP, awards, warns) day by day, for working out past snapshots. */
async function* totalsByDay(dates) {
    const [legacy, daily, awards, warns, found] = await Promise.all([
        legacyOwn(),
        XpDaily.find({}).sort({ day: 1 }).lean(),
        Award.find({}, { discordId: 1, xp: 1, timestamp: 1 }).lean(),
        Warn.find({}, { discordId: 1, xp: 1, timestamp: 1 }).lean(),
        User.find({}, { discordId: 1, invitedById: 1, accFrom: 1, rank: 1, firstJoin: 1 }).lean(),
    ])
    const byTime = (list) => list.map((r) => ({ ...r, time: r.timestamp ? new Date(r.timestamp).getTime() : -Infinity })).sort((a, b) => a.time - b.time)
    const records = { awards: byTime(awards), warns: byTime(warns) }
    const sums = { awards: new Map(), warns: new Map() }
    const next = { daily: 0, awards: 0, warns: 0 }
    const own = legacy

    for (const date of dates) {
        const time = date.getTime()
        for (; next.daily < daily.length && daily[next.daily].day.getTime() < time; next.daily++) addInto(ownOf(own, daily[next.daily].u), daily[next.daily])
        for (const kind of ['awards', 'warns']) {
            const list = records[kind]
            for (; next[kind] < list.length && list[next[kind]].time < time; next[kind]++) {
                const r = list[next[kind]]
                sums[kind].set(r.discordId, (sums[kind].get(r.discordId) || 0) + (r.xp || 0))
            }
        }
        yield { date, data: { own, awards: sums.awards, warns: sums.warns, ...relations(found, date) } }
    }
}

/**
 * Works the XP snapshots out again with the current rules. Snapshots from before the event log
 * can't be (there are no events for them): each member's are moved by the same amount as their
 * first snapshot after the log started, so the XP gained across the switch stays right.
 */
async function rebuildSnapshots() {
    const logStart = state.logStart
    const snapshots = await XpSnapshot.find({}, { discordId: 1, date: 1, totalXp: 1, chatXp: 1, callXp: 1 }).sort({ date: 1 }).lean()
    const after = snapshots.filter((s) => s.date >= logStart)
    if (!after.length) return 0

    const byDate = new Map()
    for (const s of after) {
        const time = s.date.getTime()
        if (!byDate.has(time)) byDate.set(time, [])
        byDate.get(time).push(s)
    }
    const updates = []
    const firstChange = new Map() // id -> how much their first snapshot after the log start moved
    const dates = [...byDate.keys()].map((time) => new Date(time))
    for await (const { date, data } of totalsByDay(dates)) {
        const list = byDate.get(date.getTime())
        const xps = computeAll(new Set(list.map((s) => s.discordId)), data)
        for (const s of list) {
            const xp = xps.get(s.discordId)
            if (!firstChange.has(s.discordId)) {
                firstChange.set(s.discordId, { totalXp: xp.totalXp - (s.totalXp || 0), chatXp: xp.chatXp - (s.chatXp || 0), callXp: xp.callXp - (s.callXp || 0) })
            }
            updates.push({ updateOne: { filter: { _id: s._id }, update: { $set: { totalXp: xp.totalXp, chatXp: xp.chatXp, callXp: xp.callXp } } } })
        }
    }
    for (const s of snapshots) {
        const change = s.date < logStart && firstChange.get(s.discordId)
        if (!change) continue
        const moved = (field) => (s[field] || 0) + change[field]
        updates.push({ updateOne: { filter: { _id: s._id }, update: { $set: { totalXp: moved('totalXp'), chatXp: moved('chatXp'), callXp: moved('callXp') } } } })
    }
    for (let i = 0; i < updates.length; i += BATCH) await XpSnapshot.bulkWrite(updates.slice(i, i + BATCH), { ordered: false })
    return updates.length
}

async function rebuild(version, why) {
    const started = Date.now()
    log('system', `XP store: ${why}, working the XP out again from the events...`)
    const { events, days } = await rebuildDaily()
    const snapshots = await rebuildSnapshots()
    await XpMeta.updateOne({ _id: META_ID }, { rulesVersion: version, builtAt: new Date() })
    log('system', `XP store: rebuilt (${events} events, ${days} member-days, ${snapshots} snapshots) in ${Date.now() - started} ms`)
}

// --- Starting ----------------------------------------------------------------------------------

/** Reads the meta document, rebuilds if the rules changed and loads everything into memory. */
async function sync({ forceRebuild = false } = {}) {
    let meta = await XpMeta.findById(META_ID).lean()
    if (!meta) {
        await migrate()
        meta = await XpMeta.findById(META_ID).lean()
    }
    state.logStart = meta.logStart
    const version = rules.rulesVersion()
    if (meta.rulesVersion !== version) await rebuild(version, 'the XP rules changed')
    else if (forceRebuild) await rebuild(version, 'an event was changed by hand')
    await loadOwn()
    await loadMeta()
}

let versionTimer = null

/**
 * Loads the store. Call once, after connecting to MongoDB. Until it is ready, XP reads and writes
 * wait; if loading fails it is tried again every minute.
 */
async function init() {
    const started = Date.now()
    for (;;) {
        try {
            await Promise.all([XpEvent.init(), XpDaily.init(), XpLegacy.init()])
            await exclusive(() => sync())
            break
        } catch (err) {
            console.error('XP store: loading failed, trying again in a minute:', err)
            await new Promise((resolve) => setTimeout(resolve, VERSION_CHECK_MS))
        }
    }
    markReady()
    log('system', `XP store: ready (${state.own.size} members) in ${Date.now() - started} ms`)

    // XP settings edited in the web panel change the rules without a restart
    versionTimer ??= setInterval(() => {
        refreshIfRulesChanged().catch((err) => console.error('XP store: checking the rules failed:', err))
    }, VERSION_CHECK_MS)
    versionTimer.unref?.()
}

async function refreshIfRulesChanged() {
    const meta = await XpMeta.findById(META_ID, { rulesVersion: 1 }).lean()
    if (meta && meta.rulesVersion !== rules.rulesVersion()) await refresh()
}

/**
 * Reloads everything from the database (after a backup restore or an edit in the web panel).
 * `restored`: the collections a backup restore replaced. A backup from before the event log has
 * the old XP totals (userxps) but no xpMeta: the log then starts again from those totals.
 */
async function refresh({ restored = [] } = {}) {
    await exclusive(() => resync(restored))
}

async function resync(restored = []) {
    if (restored.includes(UserXp.collection.collectionName) && !restored.includes(XpMeta.collection.collectionName)) {
        log.warn('system', 'XP store: restored a backup from before the event log, starting the log again from its totals')
        await Promise.all([XpMeta.deleteMany({}), XpEvent.deleteMany({}), XpDaily.deleteMany({}), XpLegacy.deleteMany({})])
    }
    await sync()
}

/**
 * Runs a backup restore with XP writes paused, then reloads the store from what was restored.
 * `restore` returns the restore result ({ collections: { name: count } }).
 */
async function whileRestoring(restore) {
    return exclusive(async () => {
        let result
        try {
            result = await restore()
            return result
        } finally {
            // Even a failed restore may have swapped some collections in
            await resync(Object.keys(result?.collections ?? {})).catch((err) => console.error('XP store: reloading after the restore failed:', err))
        }
    })
}

/**
 * After a document was changed by hand (web panel): an edited event means the XP has to be worked
 * out again; the other XP collections are reloaded; anything else (awards, warns, users) is read
 * again on the next request.
 */
async function afterEdit(collection) {
    if (collection === XpEvent.collection.collectionName) return exclusive(() => sync({ forceRebuild: true }))
    const derived = [XpDaily, XpLegacy, XpMeta].map((m) => m.collection.collectionName)
    if (derived.includes(collection)) return refresh()
    invalidate()
}

/** For tests: lets the store be used without init(). */
function _setReady() {
    markReady()
}

/** Resolves once the store is loaded. */
const whenReady = () => ready

module.exports = {
    init,
    whenReady,
    refresh,
    whileRestoring,
    afterEdit,
    invalidate,
    record,
    getXp,
    getAllXp,
    getOwnXp,
    getUsers,
    getInvites,
    // exported for tests
    worth,
    legacyFrom,
    relations,
    addInto,
    emptyOwn,
    _state: state,
    _setReady,
    _reset: () => {
        ready = new Promise((resolve) => (markReady = resolve))
    },
}
