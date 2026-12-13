const mongoose = require('mongoose')
const config = require('../config')
const settings = require('./settings')
const tautulli = require('./tautulli')
const { buildPlexYear, playFromRow, metaKeys, yearStart, yearEnd } = require('./plexRecap')

// Reads what the Plex part of the recap needs (Tautulli's play history, the titles' genres and
// cast) and keeps each year's results in memory for a while (lib/plexRecap.js does the working
// out). Also keeps who is who:
//   plexUsers: { _id: Plex account ID, discordId (null: not linked), name, hidden, linkedBy, linkedAt, seenAt }
//   plexMeta:  { _id: rating key, genres, actors, directors, year, at } (Tautulli is asked once per title)

const CURRENT_TTL = 10 * 60_000
const PAST_TTL = 6 * 3_600_000
const META_RETRY_MS = 30 * 86_400_000 // titles Plex no longer has are asked again after this
const META_PARALLEL = 4
const PLEX_ID = /^\d{1,20}$/

const cache = new Map() // year -> { at, promise }
let first = null // { at, promise } when the first play was
settings.events.on('change', (section) => {
    if (section !== 'plex') return
    cache.clear() // another Tautulli, other libraries...
    first = null
})

const db = () => {
    if (mongoose.connection.readyState !== 1) throw Object.assign(new Error('The database is not connected'), { status: 503 })
    return mongoose.connection.db
}
const coll = (name) => db().collection(name)

const enabled = () => Boolean(config.plex?.enabled) && tautulli.configured()

/** Genres, cast and year of each title, from the database or (once) from Tautulli. */
async function loadMeta(keys) {
    const meta = new Map()
    const list = [...keys]
    if (!list.length) return meta
    const saved = await coll('plexMeta').find({ _id: { $in: list } }).toArray()
    for (const m of saved) if (m.year || m.genres?.length || Date.now() - m.at < META_RETRY_MS) meta.set(m._id, m)
    const missing = list.filter((k) => !meta.has(k))
    let next = 0
    const worker = async () => {
        while (next < missing.length) {
            const key = missing[next++]
            let m
            try {
                m = await tautulli.metadata(key)
            } catch (err) {
                if (err.status === 503) throw err
                continue // try again next time
            }
            const doc = { _id: key, genres: m?.genres ?? [], actors: m?.actors ?? [], directors: m?.directors ?? [], year: m?.year ?? null, at: Date.now() }
            meta.set(key, doc)
            await coll('plexMeta').updateOne({ _id: key }, { $set: doc }, { upsert: true }).catch(() => {})
        }
    }
    await Promise.all(Array.from({ length: META_PARALLEL }, worker))
    return meta
}

async function load(year) {
    const rows = await tautulli.history(yearStart(year), yearEnd(year), { sections: config.plex.libraries ?? [] })
    const plays = rows.map(playFromRow).filter(Boolean)
    const meta = await loadMeta(metaKeys(plays))
    // Names of people who never logged in: from the history
    const named = new Map(plays.map((p) => [p.user, p.name]))
    const known = await coll('plexUsers').find({ _id: { $in: [...named.keys()] } }, { projection: { _id: 1 } }).toArray()
    const knownIds = new Set(known.map((u) => u._id))
    const fresh = [...named].filter(([id]) => !knownIds.has(id))
    if (fresh.length) {
        await coll('plexUsers').bulkWrite(fresh.map(([id, name]) => ({ updateOne: { filter: { _id: id }, update: { $setOnInsert: { discordId: null, hidden: false, name } }, upsert: true } })), { ordered: false }).catch(() => {})
    }
    return buildPlexYear(year, { plays, meta })
}

/** Everyone's Plex year: { users: Map plexId -> recap, server }. */
async function year(y) {
    const ttl = y >= new Date().getUTCFullYear() ? CURRENT_TTL : PAST_TTL
    const hit = cache.get(y)
    if (hit && Date.now() - hit.at < ttl) return hit.promise
    const promise = load(y)
    cache.set(y, { at: Date.now(), promise })
    promise.catch(() => cache.delete(y))
    return promise
}

/** The first year with plays in Tautulli, or null. */
async function firstYear() {
    if (!first || Date.now() - first.at > PAST_TTL) {
        first = { at: Date.now(), promise: tautulli.firstPlay() }
        first.promise.catch(() => (first = null))
    }
    const time = await first.promise
    return time ? new Date(time).getUTCFullYear() : null
}

// ---- Who is who --------------------------------------------------------------------------

const userDoc = (plexId) => coll('plexUsers').findOne({ _id: String(plexId) })

/** The Plex account linked to a Discord member, or null. */
async function linkOf(discordId) {
    return coll('plexUsers').findOne({ discordId: String(discordId) })
}

/** Every Plex account and who it is linked to. */
async function allUsers() {
    return coll('plexUsers').find({}).sort({ name: 1 }).toArray()
}

/**
 * Links a Plex account to a Discord member (null: unlinks it). A member has one Plex account:
 * linking a new one unlinks the old.
 */
async function setLink(plexId, discordId, { by = 'self', name } = {}) {
    plexId = String(plexId)
    if (!PLEX_ID.test(plexId)) throw Object.assign(new Error('ID da conta Plex inválido'), { status: 400 })
    if (discordId) await coll('plexUsers').updateMany({ discordId: String(discordId), _id: { $ne: plexId } }, { $set: { discordId: null } })
    const set = { discordId: discordId ? String(discordId) : null, linkedBy: discordId ? by : null, linkedAt: discordId ? new Date() : null }
    if (name) set.name = name
    await coll('plexUsers').updateOne({ _id: plexId }, { $set: set, $setOnInsert: { hidden: false } }, { upsert: true })
}

/** Someone logged in with Plex: keeps their name. */
async function seen(plexId, name) {
    await coll('plexUsers').updateOne({ _id: String(plexId) }, { $set: { name, seenAt: new Date() }, $setOnInsert: { discordId: null, hidden: false } }, { upsert: true })
}

/** Hides (or shows again) a person's Plex part of the recap. */
async function setHidden(plexId, hidden) {
    await coll('plexUsers').updateOne({ _id: String(plexId) }, { $set: { hidden: Boolean(hidden) } }, { upsert: true })
}

/**
 * The Plex accounts the panel suggests for each unlinked one: the member whose name looks the
 * same. `members`: [{ id, names: [display name, user name, global name] }].
 */
function suggest(plexUsers, members) {
    const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '')
    const out = {}
    for (const u of plexUsers) {
        if (u.discordId) continue
        const names = [u.name, u.username].map(norm).filter((n) => n.length >= 3)
        const hit = members.find((m) => m.names.map(norm).some((n) => n.length >= 3 && names.some((p) => p === n || (p.length >= 4 && n.length >= 4 && (p.includes(n) || n.includes(p))))))
        if (hit) out[u._id] = hit.id
    }
    return out
}

// ---- One person's recap --------------------------------------------------------------------

/**
 * One person's Plex year, or null (Plex off, not enough watched, hidden). `plexId`: their Plex
 * account. Plex being down gives { unavailable: true }.
 */
async function recapOf(plexId, y) {
    if (!plexId || !enabled()) return null
    const doc = await userDoc(plexId)
    if (doc?.hidden) return null
    let data
    try {
        data = await year(y)
    } catch (err) {
        console.error(`Plex recap: could not read ${y} from Tautulli:`, err.message)
        return { unavailable: true }
    }
    const recap = data.users.get(String(plexId))
    if (!recap || recap.ms < (config.plex.minHours ?? 0) * 3_600_000) return null
    let soulmate = null
    if (recap.soulmate) {
        const other = await userDoc(recap.soulmate.id)
        if (other && !other.hidden) soulmate = { ...recap.soulmate, discordId: other.discordId ?? null, name: other.name ?? data.users.get(recap.soulmate.id)?.name ?? null }
    }
    return { ...recap, soulmate }
}

/** The years with a Plex recap for this account, newest first. */
async function yearsOf(plexId) {
    if (!plexId || !enabled()) return []
    const from = await firstYear().catch(() => null)
    if (!from) return []
    const out = []
    for (let y = new Date().getUTCFullYear(); y >= from; y--) {
        const r = await recapOf(plexId, y)
        if (r && !r.unavailable) out.push(y)
    }
    return out
}

/** The server's Plex year, with the top of who watched the most (only people who aren't hidden). */
async function serverYear(y) {
    const data = await year(y)
    const people = await coll('plexUsers').find({ _id: { $in: data.server.top.map((t) => t.id) } }).toArray()
    const byId = new Map(people.map((p) => [p._id, p]))
    const top = data.server.top
        .filter((t) => !byId.get(t.id)?.hidden && (byId.get(t.id)?.discordId || byId.get(t.id)?.seenAt))
        .slice(0, 10)
        .map((t) => ({ ...t, discordId: byId.get(t.id)?.discordId ?? null, name: byId.get(t.id)?.name ?? data.users.get(t.id)?.name ?? null }))
    return { ...data.server, top }
}

module.exports = { enabled, year, firstYear, recapOf, yearsOf, serverYear, linkOf, allUsers, setLink, seen, setHidden, suggest, userDoc, PLEX_ID, clear: () => cache.clear() }
