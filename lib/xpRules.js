const crypto = require('node:crypto')
const fs = require('node:fs')
const config = require('../config')
const { usersById, idOrder } = require('./memberMerge')

// The XP rules: how much XP each event is worth. Everything here is a pure function of the event
// and the config, so the store (lib/xpStore.js) can replay every event when the rules change.
//
// rulesVersion() changes whenever this file or the XP settings in config change; the store then
// rebuilds its cache from the events. So changing a rule here is all it takes to apply it to the
// past.

const WEEK = 604_800_000
const DAILY_XP = 100 // per !daily
const CALL_XP_PER_MS = 1 / 12_000 // 5 XP per minute
const NEW_MEMBER_BOOST = 5 // XP x5 during the first week in the server

/** Group bonus for call XP by how many people were in the call. */
function groupMultiplier(people) {
    if (people <= 1) return 0.1
    return { 2: 1, 3: 1.25, 4: 1.35, 5: 1.5 }[people] ?? 1.35
}

/** New members get x5 XP during their first week. */
function boost(at, firstJoin) {
    return firstJoin && at - new Date(firstJoin) < WEEK ? NEW_MEMBER_BOOST : 1
}

/** The XP bucket ("key") of a channel and its base XP per message. */
function channelXp(channelId, categoryId) {
    const channel = config.xpChannels[channelId]
    const inCallChat = categoryId === config.categories.calls
    const base = channel?.xp ?? (categoryId === config.categories.thematicChats ? config.thematicXp : inCallChat ? config.callChatXp : config.otherChatXp)
    const key = channel?.key ?? (inCallChat ? 'callChat' : 'others')
    return { key, base }
}

/** Base XP per message of a key (for scaling the legacy totals). */
function keyBase(key) {
    if (key === 'callChat') return config.callChatXp
    if (key === 'others') return config.otherChatXp
    const channel = Object.values(config.xpChannels).find((c) => c.key === key)
    return channel?.xp ?? config.thematicXp
}

/**
 * XP of a message. `last` is when the member's previous message in the same key was: messages
 * soon after it give less (10% right after, back to 100% after 30 minutes).
 */
function messageXp({ base, at, last, firstJoin }) {
    let xp = base * boost(at, firstJoin)
    if (last) {
        const factor = 0.01 * (0.00005 * (at - new Date(last)) + 10)
        if (factor < 1) xp *= factor
    }
    return xp
}

/** XP of `ms` spent in a call with `people` people (bots and secondary accounts don't count). */
function callXp({ ms, people, at, firstJoin }) {
    return ms * CALL_XP_PER_MS * boost(at, firstJoin) * groupMultiplier(people)
}

/** XP of a !daily. */
const dailyXp = () => DAILY_XP

/**
 * A member's XP from before the event log, under the current rules: each total is scaled by how
 * much its rule changed since (e.g. a channel now worth 20 XP instead of 10 doubles that chat XP).
 * Anti-spam, boosts and group bonuses of that time can't be redone, so they stay as they were.
 */
function legacyXp(legacy) {
    const chat = {}
    const n = {}
    for (const [key, c] of Object.entries(legacy?.chat ?? {})) {
        const now = keyBase(key)
        chat[key] = c.base ? (c.xp || 0) * (now / c.base) : c.xp || 0
        n[key] = c.n || 0
    }
    const call = legacy?.call?.rate ? (legacy.call.xp || 0) * (CALL_XP_PER_MS / legacy.call.rate) : legacy?.call?.xp || 0
    const daily = legacy?.daily?.amount ? (legacy.daily.n || 0) * DAILY_XP : legacy?.daily?.xp || 0
    return { chat, n, call, callMs: legacy?.call?.ms || 0, daily, dailyN: legacy?.daily?.n || 0 }
}

// --- Invites -------------------------------------------------------------------------------------

const SERVER_OWNER_ID = '251078787796697088' // NatsuNight: counts as the inviter of whoever has none
const isId = (id) => /^\d{17,20}$/.test(id ?? '')
const hasInviter = (u) => typeof u.invitedById === 'string' && u.invitedById !== '' && u.invitedById !== 'error' // old entries can hold 'error'
const joinTime = (u) => (u.firstJoin ? new Date(u.firstJoin).getTime() : Infinity)
const joinedBy = (u, at) => !(at && u.firstJoin && new Date(u.firstJoin) >= at)

/**
 * Who invited a group of accounts (a main account and its secondary accounts): the inviter of the
 * account that joined the server first, among those with an inviter outside the group (same join
 * time: the oldest document). Nobody: the server owner (only stats and XP, the database keeps none).
 */
function groupInviter(group) {
    const ids = new Set(group.map((u) => u.discordId))
    const [first] = group.filter((u) => hasInviter(u) && !ids.has(u.invitedById)).sort((a, b) => joinTime(a) - joinTime(b) || idOrder(a, b))
    if (first) return first.invitedById
    return ids.has(SERVER_OWNER_ID) ? null : SERVER_OWNER_ID
}

/**
 * Who counts for whom, from the users documents as stored (a member saved twice counts once):
 * - alts: main id -> its secondary accounts (accFrom)
 * - invited: inviter id -> the main accounts they invited that count (finished the survey: rank 1
 *   or more; with `at`, joined by then). One invite per group of accounts, see groupInviter().
 * - inviterOf: id -> who invited them as above (secondary accounts: on their own).
 */
function relations(users, at = null) {
    const byId = usersById(users)
    const invited = new Map()
    const alts = new Map()
    const inviterOf = new Map()
    const push = (map, key, value) => {
        if (!map.has(key)) map.set(key, [])
        if (!map.get(key).includes(value)) map.get(key).push(value)
    }
    for (const u of byId.values()) if (u.accFrom && u.accFrom !== u.discordId) push(alts, u.accFrom, u.discordId)
    for (const u of byId.values()) {
        if (u.accFrom && u.accFrom !== u.discordId) {
            inviterOf.set(u.discordId, groupInviter([u]))
            continue
        }
        const group = [u, ...(alts.get(u.discordId) ?? []).map((id) => byId.get(id))].filter((x) => joinedBy(x, at))
        const inviter = groupInviter(group)
        inviterOf.set(u.discordId, inviter)
        if (inviter && u.rank >= 1 && joinedBy(u, at)) push(invited, inviter, u.discordId)
    }
    return { invited, alts, inviterOf }
}

/** Changes whenever these rules or the XP settings change. */
function rulesVersion() {
    const source = fs.readFileSync(__filename, 'utf8')
    const settings = {
        xpChannels: config.xpChannels,
        thematicXp: config.thematicXp,
        callChatXp: config.callChatXp,
        otherChatXp: config.otherChatXp,
        calls: config.categories.calls,
        thematicChats: config.categories.thematicChats,
    }
    return crypto.createHash('sha1').update(source).update(JSON.stringify(settings)).digest('hex').slice(0, 12)
}

module.exports = {
    SERVER_OWNER_ID,
    isId,
    groupInviter,
    relations,
    DAILY_XP, CALL_XP_PER_MS, groupMultiplier, boost, channelXp, keyBase, messageXp, callXp, dailyXp, legacyXp, rulesVersion }
