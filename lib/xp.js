const User = require('../models/user-schema')
const UserXp = require('../models/userXp-schema')
const Award = require('../models/award-schema')
const Warn = require('../models/warn-schema')
const { roles, xpChannels } = require('../config')

const CHAT_KEYS = [...new Set([...Object.values(xpChannels).map((c) => c.key), 'interesting', 'callChat', 'others'])]
const ONE_WEEK = 604_800_000

/** Returns the user's XP document, creating it if needed. */
async function getOrCreateUserXp(discordId) {
    return UserXp.findOneAndUpdate({ discordId }, { $setOnInsert: { discordId } }, { upsert: true, returnDocument: 'after' })
}

const isNewUser = (userDb) => userDb.firstJoin && Date.now() - userDb.firstJoin < ONE_WEEK

/**
 * Applies the shared XP modifiers (new user x5, "no D-rank" boost).
 * Returns null when the user should get no XP at all.
 */
function applyBoosts(xp, userDb, userXp) {
    if (isNewUser(userDb)) xp *= 5
    if (userXp.lastDRank) {
        if (userDb.rank > 2) return null
        xp += xp * ((Date.now() - userXp.lastDRank) / 288_000_000)
    }
    return xp
}

/** Calculates every XP component for a user (affiliate XP is recursive). */
async function getXp(discordId) {
    const [userXp, awards, warns, invitedUsers, otherAccs] = await Promise.all([
        UserXp.findOne({ discordId }),
        Award.find({ discordId }),
        Warn.find({ discordId }),
        User.find({ invitedById: discordId }),
        User.find({ accFrom: discordId }),
    ])

    const sum = (items, fn) => items.reduce((total, item) => total + (fn(item) || 0), 0)

    const chatXp = userXp ? sum(CHAT_KEYS, (key) => userXp[`${key}Xp`]) : 0
    const callXp = userXp?.callXp || 0
    const dailyXp = userXp?.dailyXp || 0
    const awardsXp = sum(awards, (a) => a.xp)
    const warnsXp = sum(warns, (w) => w.xp)

    let affiliateXp = 0
    for (const user of invitedUsers) affiliateXp += 1000 + (await getXp(user.discordId)).totalXp * 0.1

    let otherAccsXp = 0
    for (const user of otherAccs) otherAccsXp += (await getXp(user.discordId)).totalXp

    const totalXp = chatXp + callXp + awardsXp - warnsXp + affiliateXp + dailyXp + otherAccsXp
    return { totalXp, chatXp, callXp, awardsXp, warnsXp, affiliateXp, dailyXp, otherAccsXp }
}

/** Gives the member the role of their rank and removes the other rank roles. */
async function syncRank(member, userDb) {
    const roleId = roles.ranks[userDb?.rank - 1]
    if (!roleId) return console.warn(`syncRank: invalid rank ${userDb?.rank} for ${member.user.tag}`)

    const toRemove = roles.ranks.filter((id) => id !== roleId && member.roles.cache.has(id))
    if (toRemove.length) await member.roles.remove(toRemove)
    if (!member.roles.cache.has(roleId)) await member.roles.add(roleId)
}

module.exports = { CHAT_KEYS, getOrCreateUserXp, applyBoosts, getXp, syncRank }
