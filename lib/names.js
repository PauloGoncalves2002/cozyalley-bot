const mongoose = require('mongoose')

// Names for Discord user IDs, for the web panel and the commands, including people who left.
//
//  - In the server: their member (nickname, avatar).
//  - Left: Discord still has every account by ID (client.users.fetch). What it says is saved in
//    the discordUsers collection, so only the first look asks Discord; it's looked up again
//    after a week.
//  - Deleted accounts: Discord only says "Deleted User", so the last tag the joins & leaves log
//    saw (historyMembers, see lib/history.js) is used, or "Deleted account".
//
// In a message, a mention (<@id>) of someone who left shows as "<@123...>" or "@unknown-user",
// so who() gives a mention for members and their name for everyone else.

const GONE_TTL = 7 * 24 * 3_600_000
const SNOWFLAKE = /^\d{15,21}$/

const avatarOf = (u) => u?.displayAvatarURL?.({ size: 64 }) ?? null
const isDeleted = (u) => /^deleted_user_/i.test(u?.username ?? '') || u?.globalName === 'Deleted User'
const db = () => (mongoose.connection.readyState === 1 ? mongoose.connection.db : null)

function inServer(client, id) {
    for (const guild of client.guilds.cache.values()) {
        const member = guild.members.cache.get(id)
        if (member) return member
    }
    return null
}

const pending = new Map() // id -> its Discord lookup, so one asked twice isn't fetched twice

/** Asks Discord for each account (a few at a time), saving each answer; `found` fills as they come. */
async function fetchUsers(client, ids, found) {
    const one = (id) => {
        if (!pending.has(id)) {
            pending.set(id, fetchUser(client, id).finally(() => pending.delete(id)))
        }
        return pending.get(id).then((info) => { if (info) found.set(id, info) })
    }
    for (let i = 0; i < ids.length; i += 10) await Promise.all(ids.slice(i, i + 10).map(one))
}

async function fetchUser(client, id) {
    let info = null
    try {
        const u = await client.users.fetch(id, { cache: false })
        info = isDeleted(u) ? { deleted: true } : { username: u.username, globalName: u.globalName ?? null, avatar: avatarOf(u) }
    } catch (err) {
        if (err?.code === 10013) info = { deleted: true } // Unknown User: the account is gone
        // anything else (network, rate limit): nothing is saved, so it's tried again next time
    }
    const store = db()?.collection('discordUsers')
    if (info && store) await store.updateOne({ _id: id }, { $set: { ...info, at: new Date() } }, { upsert: true }).catch(() => {})
    return info
}

/** Names of accounts not in the server: saved ones, then Discord, then the joins & leaves log. */
async function resolveGone(client, ids, wait) {
    const store = db()?.collection('discordUsers')
    const saved = new Map((store ? await store.find({ _id: { $in: ids } }).toArray().catch(() => []) : []).map((d) => [d._id, d]))
    const fresh = (d) => d && Date.now() - new Date(d.at).getTime() < GONE_TTL
    const toFetch = ids.filter((id) => !fresh(saved.get(id)))

    // Asking Discord can take a while (it allows few lookups at a time): wait at most `wait` ms
    // for it; what isn't back by then keeps going in the background and is saved for next time.
    const found = new Map()
    const job = fetchUsers(client, toFetch, found).catch(() => {})
    if (wait === Infinity) await job
    else {
        let timer
        await Promise.race([job, new Promise((resolve) => { timer = setTimeout(resolve, wait) })])
        clearTimeout(timer)
    }

    // Deleted accounts (or not found): the last tag the joins & leaves log saw
    const known = (id) => found.get(id) ?? saved.get(id)
    const noName = ids.filter((id) => !known(id)?.username)
    const tags = new Map()
    if (noName.length && db()) {
        const events = await db().collection('historyMembers')
            .find({ u: { $in: noName }, tag: { $exists: true } }, { projection: { u: 1, tag: 1, at: 1 } })
            .sort({ at: 1 })
            .toArray()
            .catch(() => [])
        for (const e of events) tags.set(e.u, e.tag)
    }

    const result = {}
    for (const id of ids) {
        const info = known(id)
        if (info?.username) result[id] = { name: info.globalName ?? info.username, username: info.username, avatar: info.avatar ?? null, inServer: false }
        else if (tags.has(id)) result[id] = { name: tags.get(id), username: tags.get(id), avatar: null, inServer: false, deleted: Boolean(info?.deleted) }
        else if (info?.deleted) result[id] = { name: null, username: null, avatar: null, inServer: false, deleted: true }
        else result[id] = { name: null, inServer: false }
    }
    return result
}

/**
 * Names and avatars for Discord user IDs: { id: { name, username, avatar, inServer, deleted? } }.
 * `name` is null when nothing could be found, or for a deleted account with no tag on record.
 * With `wait` (ms), Discord lookups still running by then finish in the background.
 */
async function lookup(client, ids, { wait = Infinity } = {}) {
    const result = {}
    const missing = new Set()
    for (const id of new Set(ids)) {
        if (!SNOWFLAKE.test(id ?? '')) continue
        const member = inServer(client, id)
        if (member) result[id] = { name: member.displayName, username: member.user.username, avatar: avatarOf(member), inServer: true }
        else missing.add(id)
    }
    // Members not cached yet
    for (const guild of client.guilds.cache.values()) {
        const list = [...missing]
        for (let i = 0; i < list.length; i += 100) {
            try {
                const fetched = await guild.members.fetch({ user: list.slice(i, i + 100), time: 5000 })
                for (const member of fetched.values()) {
                    result[member.id] = { name: member.displayName, username: member.user.username, avatar: avatarOf(member), inServer: true }
                    missing.delete(member.id)
                }
            } catch {}
        }
    }
    if (missing.size) Object.assign(result, await resolveGone(client, [...missing], wait))
    return result
}

/** How to show someone in a message: a mention if they're in the server, else their name. */
function label(id, info) {
    if (info?.inServer || !info) return `<@${id}>`
    if (info.deleted && !info.username) return 'deleted account'
    if (!info.name) return `<@${id}>`
    return `**${info.name.replace(/[*_~`|\\]/g, '\\$&')}** (${info.deleted ? 'deleted account' : 'left'})`
}

/** Map id -> how to show them in a message (see label()). */
async function who(client, ids) {
    const list = [...new Set(ids.filter((id) => SNOWFLAKE.test(id ?? '')))]
    const found = list.length ? await lookup(client, list, { wait: 10_000 }).catch(() => ({})) : {}
    return new Map(list.map((id) => [id, label(id, found[id])]))
}

/** One person, for a message. */
async function whoOne(client, id) {
    if (!SNOWFLAKE.test(id ?? '')) return String(id ?? '?')
    return (await who(client, [id])).get(id)
}

module.exports = { lookup, who, whoOne, label }
