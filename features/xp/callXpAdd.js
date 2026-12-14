const { Events } = require('discord.js')
const User = require('../../models/user-schema')
const UserXp = require('../../models/userXp-schema')
const { channels } = require('../../config')
const xpStore = require('../../lib/xpStore')
const { isSupporter, rankStreakOf } = require('../../lib/xp')
const log = require('../../lib/logRoutes')

// Call XP is settled whenever someone joins or leaves a call: everyone in it
// gets XP for the time since their last settlement, based on how many people
// were there during that time. Then their timer restarts.
//
// Someone deafened (by themselves or by a mod) or in the server's AFK channel is "away": they get
// what someone alone gets (x0.1) and don't count for the others' group bonus. So deafening or
// undeafening also settles the call, to split the time at that point.

const ONE_DAY = 86_400_000

/** People that count for the group bonus: no bots, no secondary accounts. */
async function countPeople(members) {
    const humans = members.filter((m) => !m.user.bot).map((m) => m.id)
    if (!humans.length) return 0
    return User.countDocuments({ discordId: { $in: humans }, accFrom: { $in: [null, ''] } })
}

/** Whether a voice state is away: deafened, or in the server's AFK channel. */
function isAway(state) {
    if (!state?.channelId) return false
    return Boolean(state.selfDeaf || state.serverDeaf) || state.channelId === state.guild?.afkChannelId
}

/**
 * Who was in `channel` during the time being settled, and whether they were away then. The channel
 * already shows the new state, so `leaver` and `changed` (states from before the update) say how
 * those two were; `joiner` (a member) only just arrived and wasn't there. No bots.
 */
function whoWasThere(channel, { leaver, joiner, changed } = {}) {
    const there = new Map()
    for (const m of channel.members.values()) {
        if (!m.user.bot && m.id !== joiner?.id) there.set(m.id, { member: m, away: isAway(m.voice), stays: true })
    }
    if (changed?.member && there.has(changed.id)) there.get(changed.id).away = isAway(changed)
    if (leaver?.member && !leaver.member.user.bot) there.set(leaver.id, { member: leaver.member, away: isAway(leaver), stays: false })
    return [...there.values()]
}

async function settle(member, people, stillInCall, away, { channelId, others } = {}) {
    const memberId = member.id
    const userDb = await User.findOne({ discordId: memberId }, { firstJoin: 1, birthday: 1, rank: 1, rankChangedAt: 1, rankStreakSince: 1 }).lean()
    const now = new Date()
    // Restart their timer and read the old one in the same step, so a time is never counted twice
    const userXp = await UserXp.findOneAndUpdate(
        { discordId: memberId },
        { $set: { inCallSince: stillInCall ? now : null } },
        { upsert: true, projection: { inCallSince: 1 } },
    ).lean()

    const elapsed = userXp?.inCallSince ? now - userXp.inCallSince : 0
    const ms = elapsed > 0 && elapsed < ONE_DAY ? elapsed : 0 // ignore stale timers (e.g. bot was offline)
    if (!userDb || !ms) return

    const event = { u: memberId, t: 'call', at: now, ms, people, ...rankStreakOf(userDb, now) }
    if (away) event.away = true
    if (channelId) event.vc = channelId
    if (others?.length) event.w = others // who they were with, for the yearly recap
    if (isSupporter(member)) event.sup = true
    const xp = await xpStore.record(event, { firstJoin: userDb.firstJoin, birthday: userDb.birthday })
    log('xpGain', `XP: ${member.user.tag} +${xp.toFixed(1)} call XP for ${Math.round(ms / 60_000)} min with ${people} people${away ? ' (away)' : ''}`)
}

/**
 * Settles everyone in `channel`, plus optionally someone who just left (`leaver`, their old voice
 * state) or whose deafen changed (`changed`, their old voice state). `joiner`: a member who just
 * joined, whose timer only starts.
 */
async function settleChannel(channel, { leaver, joiner, changed } = {}) {
    if (!channel || channel.id === channels.createCall) return

    const there = whoWasThere(channel, { leaver, joiner, changed })
    const people = await countPeople(there.filter((p) => !p.away).map((p) => p.member))

    const ids = there.map((p) => p.member.id)
    await Promise.all(there.map((p) => settle(p.member, people, p.stays, p.away, { channelId: channel.id, others: ids.filter((id) => id !== p.member.id) })))
    if (joiner && !joiner.user.bot) await settle(joiner, 0, true) // just starts the timer
}

/**
 * At startup the bot doesn't know what happened in the calls while it was offline. People in a
 * call now get a running timer (kept if it started less than a day ago, so a quick restart loses
 * nothing); everyone else's timer stops, because when they left is unknown.
 */
async function resumeTimers(client) {
    const inCall = []
    for (const guild of client.guilds.cache.values()) {
        for (const state of guild.voiceStates.cache.values()) {
            if (state.channelId && state.channelId !== channels.createCall && !state.member?.user.bot) inCall.push(state.id)
        }
    }
    const now = new Date()
    const [stopped, kept, started] = await Promise.all([
        UserXp.updateMany({ discordId: { $nin: inCall }, inCallSince: { $ne: null } }, { $set: { inCallSince: null } }),
        UserXp.countDocuments({ discordId: { $in: inCall }, inCallSince: { $gt: new Date(now - ONE_DAY) } }),
        UserXp.updateMany(
            { discordId: { $in: inCall }, $or: [{ inCallSince: null }, { inCallSince: { $lte: new Date(now - ONE_DAY) } }] },
            { $set: { inCallSince: now } },
        ),
    ])
    // People with no XP document yet
    const existing = new Set((await UserXp.find({ discordId: { $in: inCall } }, { discordId: 1 }).lean()).map((u) => u.discordId))
    const missing = inCall.filter((id) => !existing.has(id))
    if (missing.length) await UserXp.insertMany(missing.map((discordId) => ({ discordId, inCallSince: now })))

    const startedCount = started.modifiedCount + missing.length
    log('system', `Call XP: ${inCall.length} in calls at startup (${kept} timer(s) kept, ${startedCount} started), ${stopped.modifiedCount} stale timer(s) stopped`)
}

module.exports = (client) => {
    client.once(Events.ClientReady, () => resumeTimers(client).catch((err) => console.error('callXpAdd: startup check failed:', err)))

    client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
        try {
            if (oldState.channelId === newState.channelId) {
                // Same call: only a deafen change matters (mute, stream, camera don't)
                if (newState.channel && isAway(oldState) !== isAway(newState)) await settleChannel(newState.channel, { changed: oldState })
                return
            }
            if (oldState.channel) await settleChannel(oldState.channel, { leaver: oldState })
            if (newState.channel) await settleChannel(newState.channel, { joiner: newState.member })
        } catch (err) {
            console.error('callXpAdd:', err)
        }
    })
}

module.exports.isAway = isAway
module.exports.whoWasThere = whoWasThere
