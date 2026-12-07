const { Events } = require('discord.js')
const User = require('../../models/user-schema')
const UserXp = require('../../models/userXp-schema')
const { channels } = require('../../config')
const { applyBoosts } = require('../../lib/xp')

// Call XP is settled whenever someone joins or leaves a call: everyone in it
// gets XP for the time since their last settlement, based on how many people
// were there during that time. Then their timer restarts.

const ONE_DAY = 86_400_000
const XP_PER_MS = 1 / 12_000

function groupMultiplier(people) {
    if (people <= 1) return 0.1
    return { 2: 1, 3: 1.25, 4: 1.35, 5: 1.5 }[people] ?? 1.35
}

/** People that count for the group bonus: no bots, no secondary accounts. */
async function countPeople(members) {
    const humans = members.filter((m) => !m.user.bot).map((m) => m.id)
    if (!humans.length) return 0
    return User.countDocuments({ discordId: { $in: humans }, accFrom: { $in: [null, ''] } })
}

async function settle(member, people, stillInCall) {
    const memberId = member.id
    const [userDb, userXp] = await Promise.all([User.findOne({ discordId: memberId }), UserXp.findOne({ discordId: memberId })])
    const now = new Date()

    const elapsed = userXp?.inCallSince ? now - userXp.inCallSince : 0
    const ms = elapsed > 0 && elapsed < ONE_DAY ? elapsed : 0 // ignore stale timers (e.g. bot was offline)

    let xp = 0
    if (userDb && ms) xp = applyBoosts(ms * XP_PER_MS, userDb) * groupMultiplier(people)

    await UserXp.updateOne(
        { discordId: memberId },
        { $inc: { callXp: xp, callM: ms }, $set: { inCallSince: stillInCall ? now : null } },
        { upsert: true },
    )
    if (ms) console.log(`XP: ${member.user.tag} +${xp.toFixed(1)} call XP for ${Math.round(ms / 60_000)} min with ${people} people`)
}

/** Settles everyone currently in `channel`, plus optionally someone who just left. */
async function settleChannel(channel, { leaver, joiner } = {}) {
    if (!channel || channel.id === channels.createCall) return

    const before = channel.members.filter((m) => m.id !== joiner?.id && !m.user.bot)
    const people = (await countPeople(before)) + (leaver && !leaver.user.bot ? await countPeople([leaver]) : 0)

    await Promise.all(before.map((m) => settle(m, people, true)))
    if (leaver && !leaver.user.bot) await settle(leaver, people, false)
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
    console.log(`Call XP: ${inCall.length} in calls at startup (${kept} timer(s) kept, ${startedCount} started), ${stopped.modifiedCount} stale timer(s) stopped`)
}

module.exports = (client) => {
    client.once(Events.ClientReady, () => resumeTimers(client).catch((err) => console.error('callXpAdd: startup check failed:', err)))

    client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
        if (oldState.channelId === newState.channelId) return

        try {
            if (oldState.channel) await settleChannel(oldState.channel, { leaver: oldState.member })
            if (newState.channel) await settleChannel(newState.channel, { joiner: newState.member })
        } catch (err) {
            console.error('callXpAdd:', err)
        }
    })
}
