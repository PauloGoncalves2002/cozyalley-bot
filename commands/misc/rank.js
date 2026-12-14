const { EmbedBuilder } = require('discord.js')
const User = require('../../models/user-schema')
const XpSnapshot = require('../../models/xpSnapshot-schema')
const config = require('../../config')
const { rankRequirements } = config
const { getMember, numberWithSpaces, memberColor } = require('../../lib/utils')
const { getXp, rankStreakOf } = require('../../lib/xp')
const { rankStreakBoost } = require('../../lib/xpRules')
const { startOfDay, checkRequirements } = require('../../lib/ranks')
const names = require('../../lib/names')

const list = (checks) =>
    checks.map((c) => `${c.ok ? '✅' : '❌'} **${c.label}:** ${numberWithSpaces(c.have)} / ${numberWithSpaces(c.need)}`).join('\n')

// To keep a rank, the totals already reached almost never matter again: only show the recent XP
// requirement and any total that is no longer met
const keepChecks = (checks) => checks.filter((c) => c.recent || !c.ok)

/** The rank streak line: days without dropping a rank and the XP multiplier they give. */
function streakLine(userDb) {
    const s = config.rankStreak
    if (!s?.enabled) return null
    const { rk, rs = 0 } = rankStreakOf(userDb)
    const days = `${rs} day${rs === 1 ? '' : 's'} without dropping a rank`
    if (rk < s.fromRank) return `🔥 ${days}. From ${rankRequirements[s.fromRank - 1]?.name ?? `rank ${s.fromRank}`} up, each day adds XP.`
    const boost = rankStreakBoost(rk, rs)
    const pct = (x) => `${Math.round((x - 1) * 1000) / 10}%`
    return `🔥 ${days}: **+${pct(boost)} XP** in chats and calls${boost >= s.max ? ' (the most)' : ` (up to +${pct(s.max)})`}. Dropping a rank starts it again.`
}

module.exports = {
    description: "Shows a user's rank and what they need for the next one",
    usage: '[user]',
    aliases: ['ranks', 'nivel'],
    slash: { options: [{ type: 'user', name: 'user', description: 'Whose rank to show (you, if empty)' }] },
    run: async ({ message, args }) => {
        const member = getMember(message, args.join(' '))
        if (!member) return message.reply({ content: `Couldn't find a member called "${args.join(' ')}" in the server.`, allowedMentions: { parse: [] } })
        if (member.user.bot) return message.reply("You can't do that with bots...")

        const userDb = await User.findOne({ discordId: member.id })
        if (!userDb?.rank) return message.reply(`${member.displayName} hasn't completed the welcome survey yet.`)
        if (userDb.accFrom) {
            return message.reply({
                content: `${member.displayName} is a secondary account: its XP counts for ${await names.whoOne(message.client, userDb.accFrom)}, which has the rank.`,
                allowedMentions: { parse: [] },
            })
        }

        const today = startOfDay()
        const [xp, history] = await Promise.all([
            getXp(member.id),
            XpSnapshot.find({ discordId: member.id, date: { $lt: today } }).sort({ date: 1 }).lean(),
        ])

        const rank = Math.min(userDb.rank, rankRequirements.length)
        const embed = new EmbedBuilder()
            .setColor(memberColor(member))
            .setTitle(`${member.displayName} - ${rankRequirements[rank - 1].name}`)
            .setThumbnail(member.user.displayAvatarURL())
            .setFooter({ text: 'Ranks are updated once a day' })

        const streak = streakLine(userDb)
        if (streak) embed.addFields({ name: 'Rank streak', value: streak })
        if (rank > 1) embed.addFields({ name: `To keep ${rankRequirements[rank - 1].name}:`, value: list(keepChecks(checkRequirements(rank - 1, xp, history, today))) })
        if (rank < rankRequirements.length) {
            embed.addFields({ name: `Next rank: ${rankRequirements[rank].name}`, value: list(checkRequirements(rank, xp, history, today)) })
        } else {
            embed.setDescription('Highest rank! 💎')
        }
        return message.channel.send({ embeds: [embed] })
    },
}
