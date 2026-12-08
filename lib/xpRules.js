const crypto = require('node:crypto')
const fs = require('node:fs')
const config = require('../config')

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

module.exports = { DAILY_XP, CALL_XP_PER_MS, groupMultiplier, boost, channelXp, keyBase, messageXp, callXp, dailyXp, legacyXp, rulesVersion }
