const xpStore = require('./xpStore')
const { roles } = require('../config')

// XP of a member, as the rest of the bot reads it. The XP itself is worked out by the XP store
// (lib/xpStore.js) from the event log with the rules in lib/xpRules.js; userxps only keeps
// live state now (when each member's last message per channel was, call timers, last !daily).

/**
 * A member's XP: { totalXp, chatXp, callXp, awardsXp, warnsXp, affiliateXp, dailyXp, gamesXp, otherAccsXp }.
 * Includes invited members (affiliate XP) and secondary accounts (see lib/xpGraph.js).
 */
const getXp = (discordId) => xpStore.getXp(discordId)

/**
 * Supporters get more XP (see lib/xpRules.js): members with the Plus role (roles.plus in config)
 * or boosting the server with Nitro.
 */
function isSupporter(member) {
    if (!member) return false
    return Boolean(member.premiumSince) || Boolean(roles.plus && member.roles?.cache?.has(roles.plus))
}

/** Gives the member the role of their rank and removes the other rank roles. */
async function syncRank(member, userDb) {
    const roleId = roles.ranks[userDb?.rank - 1]
    if (!roleId) return console.error(`syncRank: invalid rank ${userDb?.rank} for ${member.user.tag}`)

    const toRemove = roles.ranks.filter((id) => id !== roleId && member.roles.cache.has(id))
    if (toRemove.length) await member.roles.remove(toRemove)
    if (!member.roles.cache.has(roleId)) await member.roles.add(roleId)
}

module.exports = { getXp, syncRank, isSupporter }
