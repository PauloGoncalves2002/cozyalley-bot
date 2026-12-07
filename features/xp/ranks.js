const { EmbedBuilder, Events } = require('discord.js')
const User = require('../../models/user-schema')
const XpSnapshot = require('../../models/xpSnapshot-schema')
const { channels, roles, rankRequirements } = require('../../config')
const { getXp, syncRank } = require('../../lib/xp')
const { DAY, startOfDay, targetRank, nextRank, rankChange } = require('../../lib/ranks')
const { fetchAllMembers } = require('../../lib/members')

// Once a day: save every member's XP (the history the "recent XP" requirements need),
// then move each member to the rank their XP gives them.

const HOUR = 3_600_000
const KEEP_HISTORY = 400 * DAY // a bit more than the longest period (a year)
let lastRun = 0

async function updateMember(member, userDb, today, xpCache) {
    // Already done today (e.g. the bot restarted in the middle of a run)
    if (await XpSnapshot.exists({ discordId: member.id, date: today })) return

    const xp = await getXp(member.id, xpCache)
    const history = await XpSnapshot.find({ discordId: member.id, date: { $gte: new Date(today - KEEP_HISTORY) } })
        .sort({ date: 1 })
        .lean()
    await XpSnapshot.create({ discordId: member.id, date: today, totalXp: xp.totalXp, chatXp: xp.chatXp, callXp: xp.callXp })

    const current = Math.min(userDb.rank, rankRequirements.length)
    const rank = nextRank(current, targetRank(xp, history, today), userDb.rankChangedAt)
    if (rank === userDb.rank) return

    // Highest rank ever had; members ranked before this was saved start from their current rank
    const highest = Math.max(userDb.highestRank ?? 0, current)
    await User.updateOne({ discordId: member.id }, { rank, rankChangedAt: new Date(), highestRank: Math.max(highest, rank) })
    await syncRank(member, { rank })
    // The first time a member is ranked (e.g. the first run for everyone) only goes to the log,
    // so the public channel isn't flooded
    await announce(member, current, rank, rankChange(current, rank, highest), history.length > 0)
}

// Public announcements: promotions in "good news", demotions in "bad news"
const ANNOUNCEMENTS = {
    reached: { channel: 'goodNews', title: 'Rank up!', text: (member, name) => `${member} reached **${name}** for the first time! 🎉` },
    returned: { channel: 'goodNews', title: 'Back in rank!', text: (member, name) => `${member} is back to **${name}**! 💪` },
    dropped: { channel: 'badNews', title: 'Rank down', text: (member, name) => `${member} dropped to **${name}**. Stay active to climb back up!` },
}

async function announce(member, from, to, kind, isPublic) {
    const name = rankRequirements[to - 1].name
    console.log(`Rank: ${member.user.tag} ${rankRequirements[from - 1].name} -> ${name} (${kind})`)

    const log = new EmbedBuilder()
        .setColor(kind === 'dropped' ? '#ff9900' : '#00ff00')
        .setDescription(`**> User:** ${member} (${member.id})\n**> Rank:** ${rankRequirements[from - 1].name} → ${name} (${kind})`)
        .setTimestamp()
    await member.guild.channels.cache.get(channels.botLog)?.send({ embeds: [log] })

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

async function dailyUpdate(client) {
    const today = startOfDay()
    if (lastRun === today.getTime()) return
    lastRun = today.getTime()

    const guild = client.guilds.cache.get(roles.everyone) // the @everyone role has the server's ID
    if (!guild) return console.warn('ranks: server not found')

    console.log('Daily rank update: starting')
    const members = await fetchAllMembers(guild)
    const users = await User.find({ rank: { $gte: 1 } })
    let done = 0
    let failed = 0
    const xpCache = new Map() // invited/secondary accounts' XP is worked out once for the whole run
    for (const userDb of users) {
        const member = members.get(userDb.discordId)
        if (!member) continue
        done++
        await updateMember(member, userDb, today, xpCache).catch((err) => {
            failed++
            console.error(`ranks: ${member.user.tag}:`, err.message)
        })
    }
    await XpSnapshot.deleteMany({ date: { $lt: new Date(today - KEEP_HISTORY) } })
    console.log(`Daily rank update done (${done} members${failed ? `, ${failed} failed` : ''})`)
}

module.exports = (client) => {
    const run = () =>
        dailyUpdate(client).catch((err) => {
            lastRun = 0 // try again at the next hourly check instead of skipping the day
            console.error('ranks: daily update failed, retrying within the hour:', err)
        })
    client.once(Events.ClientReady, () => {
        run()
        setInterval(run, HOUR) // runs the first time it fires on a new (UTC) day
    })
}
