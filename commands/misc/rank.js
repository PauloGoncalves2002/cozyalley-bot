const { EmbedBuilder } = require('discord.js')
const User = require('../../models/user-schema')
const XpSnapshot = require('../../models/xpSnapshot-schema')
const { rankRequirements } = require('../../config')
const { getMember, numberWithSpaces, memberColor } = require('../../lib/utils')
const { getXp } = require('../../lib/xp')
const { startOfDay, checkRequirements } = require('../../lib/ranks')

// Total XP can go down (warns, an invited member leaving...), so XP gained in a period can be
// negative; it shows as 0, which fails the requirement all the same
const list = (checks) =>
    checks.map((c) => `${c.ok ? '✅' : '❌'} **${c.label}:** ${numberWithSpaces(Math.max(c.have, 0))} / ${numberWithSpaces(c.need)}`).join('\n')

// To keep a rank, the totals already reached almost never matter again: only show the recent XP
// requirement and any total that is no longer met
const keepChecks = (checks) => checks.filter((c) => c.recent || !c.ok)

module.exports = {
    description: "Shows a user's rank and what they need for the next one",
    usage: '[user]',
    aliases: ['ranks', 'nivel'],
    slash: { options: [{ type: 'user', name: 'user', description: 'Whose rank to show (you, if empty)' }] },
    run: async ({ message, args }) => {
        const member = getMember(message, args[0])
        if (member.user.bot) return message.reply("You can't do that with bots...")

        const userDb = await User.findOne({ discordId: member.id })
        if (!userDb?.rank) return message.reply(`${member.displayName} hasn't completed the welcome survey yet.`)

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

        if (rank > 1) embed.addFields({ name: `To keep ${rankRequirements[rank - 1].name}:`, value: list(keepChecks(checkRequirements(rank - 1, xp, history, today))) })
        if (rank < rankRequirements.length) {
            embed.addFields({ name: `Next rank: ${rankRequirements[rank].name}`, value: list(checkRequirements(rank, xp, history, today)) })
        } else {
            embed.setDescription('Highest rank! 💎')
        }
        return message.channel.send({ embeds: [embed] })
    },
}
