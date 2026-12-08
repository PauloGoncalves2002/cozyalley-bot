const { EmbedBuilder } = require('discord.js')
const XpSnapshot = require('../../models/xpSnapshot-schema')
const User = require('../../models/user-schema')
const { color } = require('../../config')
const { numberWithSpaces } = require('../../lib/utils')
const { fetchAllMembers } = require('../../lib/members')

// Uses the daily XP snapshots (saved by the rank update), so it costs a single query.
const TYPES = {
    total: { field: 'totalXp', label: 'Total XP' },
    chat: { field: 'chatXp', label: 'Chat XP' },
    call: { field: 'callXp', label: 'Call XP' },
}
const ALIASES = { xp: 'total', all: 'total', messages: 'chat', voice: 'call' }
const MEDALS = ['🥇', '🥈', '🥉']
const SHOWN = 10
const RECENT = 3 * 86_400_000

module.exports = {
    description: 'Shows the members with the most XP',
    usage: '[total | chat | call]',
    aliases: ['leaderboard', 'lb', 'ranking'],
    slash: { options: [{ type: 'string', name: 'type', description: 'Which XP to rank by', choices: ['total', 'chat', 'call'] }] },
    run: async ({ message, args }) => {
        const arg = args[0]?.toLowerCase() ?? 'total'
        const type = TYPES[ALIASES[arg] ?? arg]
        if (!type) return message.reply('Choose `total`, `chat` or `call`.')

        const latest = await XpSnapshot.findOne({}, { date: 1 }).sort({ date: -1 }).lean()
        if (!latest) return message.reply('There is no leaderboard yet, it is made once a day.')

        // Each member's latest snapshot from the last few days, so a daily update still running doesn't cut the list short
        const [snapshots, members, alts] = await Promise.all([
            XpSnapshot.aggregate([
                { $match: { date: { $gte: new Date(latest.date - RECENT) } } },
                { $sort: { date: -1 } },
                { $group: { _id: '$discordId', [type.field]: { $first: `$${type.field}` } } },
                { $sort: { [type.field]: -1 } },
                { $project: { _id: 0, discordId: '$_id', [type.field]: 1 } },
            ]),
            fetchAllMembers(message.guild),
            User.find({ accFrom: { $nin: [null, ''] } }, { discordId: 1 }).lean(),
        ])
        // Only people still in the server, and only main accounts (a secondary account's XP already counts for its main)
        const secondary = new Set(alts.map((a) => a.discordId))
        const ranking = snapshots.filter((s) => members.has(s.discordId) && !secondary.has(s.discordId))

        const line = (s, i) => `${MEDALS[i] ?? `**${i + 1}.**`} <@${s.discordId}> - ${numberWithSpaces(s[type.field])} xp`
        const lines = ranking.slice(0, SHOWN).map(line)
        const own = ranking.findIndex((s) => s.discordId === message.author.id)
        if (own >= SHOWN) lines.push('...', line(ranking[own], own))

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(`Leaderboard - ${type.label}`)
            .setDescription(lines.join('\n') || 'Nobody yet.')
            .setFooter({ text: 'Updated once a day' })
            .setTimestamp(latest.date)
        return message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } })
    },
}
