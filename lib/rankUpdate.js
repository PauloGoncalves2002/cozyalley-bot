const { EmbedBuilder } = require('discord.js')
const User = require('../models/user-schema')
const XpSnapshot = require('../models/xpSnapshot-schema')
const RankChange = require('../models/rankChange-schema')
const { channels, roles, rankRequirements } = require('../config')
const { getXp, syncRank } = require('./xp')
const { DAY, DEMOTION_COOLDOWN, targetRank, nextRank, rankChange, rankStreakSince } = require('./ranks')
const log = require('./logRoutes')

// Works out and applies a member's rank. Used by the daily update (features/xp/ranks.js) and by
// !rankupdate.

const KEEP_HISTORY = 400 * DAY // a bit more than the longest period (a year)

/** The member's snapshots before `today`, oldest first. */
function loadHistory(discordId, today) {
    return XpSnapshot.find({ discordId, date: { $gte: new Date(today - KEEP_HISTORY), $lt: today } })
        .sort({ date: 1 })
        .lean()
}

/**
 * What rank the member should have today: `current`, `target` (what their XP gives) and `rank`
 * (where they go now: promotions at once, drops one rank a week). `dropBlockedUntil` is set when a
 * drop is waiting for the weekly limit.
 */
async function evaluate(member, userDb, today, xpCache) {
    const [xp, history] = await Promise.all([getXp(member.id, xpCache), loadHistory(member.id, today)])
    const current = Math.min(userDb.rank, rankRequirements.length)
    const target = targetRank(xp, history, today)
    const rank = nextRank(current, target, userDb.rankChangedAt)
    const dropBlockedUntil = target < current && rank === current ? new Date(userDb.rankChangedAt.getTime() + DEMOTION_COOLDOWN) : null
    return { xp, history, current, target, rank, dropBlockedUntil }
}

/** Saves the new rank, gives the role and announces it. Returns the kind of change, or null. */
async function applyRank(member, userDb, { current, rank, history }) {
    if (rank === userDb.rank) return null

    // Highest rank ever had; members ranked before this was saved start from their current rank
    const highest = Math.max(userDb.highestRank ?? 0, current)
    const at = new Date()
    // The rank streak (lib/xpRules.js rankStreakBoost) starts again on a drop and goes on through a promotion
    const streakSince = rankStreakSince(userDb, rank, at)
    await User.updateOne({ discordId: member.id }, { rank, rankChangedAt: at, rankStreakSince: streakSince, highestRank: Math.max(highest, rank) })
    // kept for the yearly recap; a failure here must not stop the rank change
    await RankChange.create({ u: member.id, at, from: userDb.rank ?? null, to: rank }).catch((err) => log.warn('warnings', `Rank: couldn't save the change for the recap: ${err.message}`))
    await syncRank(member, { rank })
    const kind = rankChange(current, rank, highest)
    // The first time a member is ranked (e.g. the first run for everyone) only goes to the log,
    // so the public channel isn't flooded
    await announce(member, current, rank, kind, history.length > 0)
    return kind
}

// Public announcements: promotions in "good news", demotions in "bad news"
const ANNOUNCEMENTS = {
    reached: { channel: 'goodNews', title: 'Rank up!', text: (member, name) => `${member} reached **${name}** for the first time! 🎉` },
    returned: { channel: 'goodNews', title: 'Back in rank!', text: (member, name) => `${member} is back to **${name}**! 💪` },
    dropped: { channel: 'badNews', title: 'Rank down', text: (member, name) => `${member} dropped to **${name}**. Stay active to climb back up!` },
}

async function announce(member, from, to, kind, isPublic) {
    const name = rankRequirements[to - 1].name
    log.console('rankChange', `Rank: ${member.user.tag} ${rankRequirements[from - 1].name} -> ${name} (${kind})`)

    const logEmbed = new EmbedBuilder()
        .setColor(kind === 'dropped' ? '#ff9900' : '#00ff00')
        .setDescription(`**> User:** ${member} (${member.id})\n**> Rank:** ${rankRequirements[from - 1].name} → ${name} (${kind})`)
        .setTimestamp()
    await log.post('rankChange', { embeds: [logEmbed] }, member.guild)

    const announcement = ANNOUNCEMENTS[kind]
    if (!announcement || !isPublic) return
    const embed = new EmbedBuilder()
        .setTitle(announcement.title)
        .setColor(member.guild.roles.cache.get(roles.ranks[to - 1])?.color || (kind === 'dropped' ? '#ff9900' : '#00ff00'))
        .setThumbnail(member.user.displayAvatarURL())
        .setDescription(announcement.text(member, name))
        .setTimestamp()
    await member.guild.channels.cache.get(channels[announcement.channel])?.send({ embeds: [embed] })
}

module.exports = { KEEP_HISTORY, evaluate, applyRank }
