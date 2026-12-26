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
const CALL_XP_PER_MS = 1 / 12_000 // 5 XP per minute
const NEW_MEMBER_BOOST = 5 // XP x5 during the first week in the server
const BIRTHDAY_BOOST = 5 // XP x5 on the member's birthday (the !daily's: config.daily.birthdayMultiplier)
const SUPPORTER_BOOST = 2 // Plus role or Nitro Booster: XP x2 (their !daily: config.daily.supporterMultiplier)
const BIRTHDAY_FROM = new Date('2026-12-10T00:00:00Z') // birthdays before this give no boost (not redone for the past)
const TIME_ZONE = 'Europe/Lisbon' // the server's day, for birthdays

/** Group bonus for call XP by how many people were in the call. */
function groupMultiplier(people) {
    if (people <= 1) return 0.1
    return { 2: 1, 3: 1.25, 4: 1.35, 5: 1.5 }[people] ?? 1.35
}

const dayFormat = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' })

/** Whether `at` (in the server's time zone) is the member's birthday. 29 February counts on the 28th in other years. */
function isBirthday(at, birthday) {
    const birth = birthday && new Date(birthday)
    if (!birth || Number.isNaN(birth.getTime()) || at < BIRTHDAY_FROM) return false
    // The survey saves the date at midnight UTC, so its day is read in UTC
    let month = birth.getUTCMonth() + 1
    let day = birth.getUTCDate()
    const parts = Object.fromEntries(dayFormat.formatToParts(at).map((p) => [p.type, Number(p.value)]))
    const leap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
    if (month === 2 && day === 29 && !leap(parts.year)) day = 28
    return parts.month === month && parts.day === day
}

/**
 * XP multiplier of an event at `at`: x5 during the first week or on the member's birthday (the
 * biggest of the two), times x2 for supporters (`sup`: had the Plus role or was boosting the
 * server when the event happened, saved with the event).
 */
function boost(at, firstJoin, { birthday, sup } = {}) {
    const newMember = firstJoin && at - new Date(firstJoin) < WEEK ? NEW_MEMBER_BOOST : 1
    const time = Math.max(newMember, isBirthday(at, birthday) ? BIRTHDAY_BOOST : 1)
    return time * (sup ? SUPPORTER_BOOST : 1)
}

/**
 * Rank streak multiplier (config.rankStreak): +perDay for each whole day the member has gone
 * without dropping a rank, up to `max`, from rank `fromRank` up. `rank` and `days` are saved with
 * the event (`rk`, `rs`), so changing the settings recalculates the past.
 */
function rankStreakBoost(rank, days) {
    const s = config.rankStreak
    if (!s?.enabled || !rank || rank < s.fromRank || !(days > 0)) return 1
    return Math.min(1 + days * s.perDay, s.max)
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
function messageXp({ base, at, last, firstJoin, birthday, sup, rk, rs }) {
    let xp = base * boost(at, firstJoin, { birthday, sup }) * rankStreakBoost(rk, rs)
    if (last) {
        const factor = 0.01 * (0.00005 * (at - new Date(last)) + 10)
        if (factor < 1) xp *= factor
    }
    return xp
}

/**
 * XP of `ms` spent in a call with `people` people (bots, secondary accounts and people who were
 * away don't count). `away`: the member was deafened or in the AFK channel during that time, so
 * they get what someone alone gets.
 */
function callXp({ ms, people, away, at, firstJoin, birthday, sup, rk, rs }) {
    return ms * CALL_XP_PER_MS * boost(at, firstJoin, { birthday, sup }) * rankStreakBoost(rk, rs) * groupMultiplier(away ? 1 : people)
}

// The !daily's values live in config.daily (editable in the web panel, Configurações → Jogos)
const dailyBase = () => config.daily.xp
const dailyBirthdayBoost = () => config.daily.birthdayMultiplier
const dailySupporterBoost = () => config.daily.supporterMultiplier

/**
 * XP of a !daily: config.daily.xp, times its birthday multiplier on the member's birthday and its
 * supporter multiplier for supporters (x5 and x5 by default, both: x25), plus the streak bonus. No new
 * member boost. `ds`: the days in a row (see dailyStreakXp).
 */
function dailyXp({ at, birthday, sup, ds } = {}) {
    return dailyBase() * (at && isBirthday(at, birthday) ? dailyBirthdayBoost() : 1) * (sup ? dailySupporterBoost() : 1) + dailyStreakXp(ds)
}

/**
 * Extra XP of a !daily for taking it on days in a row: config.daily.streakXp for each day after the
 * first, up to streakMaxXp (0: no limit). The multipliers don't apply to it. `days` is saved with
 * the event (`ds`), so changing the settings recalculates the past; the !daily from before streaks
 * have none.
 */
function dailyStreakXp(days) {
    const { streak, streakXp, streakMaxXp } = config.daily
    if (!streak || !(days > 1)) return 0
    const xp = (days - 1) * streakXp
    return streakMaxXp > 0 ? Math.min(xp, streakMaxXp) : xp
}

/**
 * XP won or lost in a game (!aposta, !quemdisse): the amount saved with the event (`xp`, negative
 * for a lost bet). Games are not rules-based, so no boosts apply.
 */
function gameXp(event) {
    const xp = Number(event?.xp)
    return Number.isFinite(xp) ? xp : 0
}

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
    const daily = legacy?.daily?.amount ? (legacy.daily.n || 0) * dailyBase() : legacy?.daily?.xp || 0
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
        daily: [config.daily.xp, config.daily.birthdayMultiplier, config.daily.supporterMultiplier, config.daily.streak, config.daily.streakXp, config.daily.streakMaxXp],
        rankStreak: config.rankStreak,
    }
    return crypto.createHash('sha1').update(source).update(JSON.stringify(settings)).digest('hex').slice(0, 12)
}

module.exports = {
    SERVER_OWNER_ID,
    WEEK, NEW_MEMBER_BOOST, BIRTHDAY_BOOST, SUPPORTER_BOOST, TIME_ZONE,
    // The !daily's values, read from config each time (they can change in the web panel)
    get DAILY_XP() { return dailyBase() },
    get DAILY_BIRTHDAY_BOOST() { return dailyBirthdayBoost() },
    get SUPPORTER_DAILY_BOOST() { return dailySupporterBoost() },
    isId,
    groupInviter,
    relations,
    CALL_XP_PER_MS, groupMultiplier, boost, rankStreakBoost, isBirthday, channelXp, keyBase, messageXp, callXp, dailyXp, dailyStreakXp, gameXp, legacyXp, rulesVersion }
