const { EmbedBuilder } = require('discord.js')
const xpStore = require('../../lib/xpStore')
const { color } = require('../../config')
const { numberWithSpaces } = require('../../lib/utils')
const { fetchAllMembers } = require('../../lib/members')

// Live: everyone's XP comes from the XP store's memory (lib/xpStore.js), so it costs no query.
const TYPES = {
    total: { field: 'totalXp', label: 'total' },
    chat: { field: 'chatXp', label: 'chat' },
    call: { field: 'callXp', label: 'call' },
}
const ALIASES = { xp: 'total', all: 'total', messages: 'chat', voice: 'call' }
const MEDALS = ['🥇', '🥈', '🥉']
const SHOWN = 10

module.exports = {
    description: 'Shows the members with the most XP',
    usage: '[total | chat | call]',
    aliases: ['leaderboard', 'lb', 'ranking'],
    slash: { options: [{ type: 'string', name: 'type', description: 'Which XP to rank by', choices: ['total', 'chat', 'call'] }] },
    texts: {
        badType: 'Choose `total`, `chat` or `call`.',
        title: 'Leaderboard - {type}',
        total: 'Total XP',
        chat: 'Chat XP',
        call: 'Call XP',
        line: '{place} <@{id}> - {xp} xp',
        nobody: 'Nobody yet.',
    },
    run: async ({ message, args, t }) => {
        const arg = args[0]?.toLowerCase() ?? 'total'
        const type = TYPES[ALIASES[arg] ?? arg]
        if (!type) return message.reply(t('badType'))

        const [users, members] = await Promise.all([xpStore.getUsers(), fetchAllMembers(message.guild)])
        // Members still in the server who finished the survey, main accounts only (a secondary
        // account's XP already counts for its main)
        const ids = [...users.values()].filter((u) => u.rank >= 1 && !u.accFrom && members.has(u.discordId)).map((u) => u.discordId)
        const xps = await xpStore.getAllXp(ids)
        const ranking = ids.map((id) => ({ id, xp: xps.get(id)[type.field] })).sort((a, b) => b.xp - a.xp)

        const line = (r, i) => t('line', { place: MEDALS[i] ?? `**${i + 1}.**`, id: r.id, xp: numberWithSpaces(r.xp) })
        const lines = ranking.slice(0, SHOWN).map(line)
        const own = ranking.findIndex((r) => r.id === message.author.id)
        if (own >= SHOWN) lines.push('...', line(ranking[own], own))

        const embed = new EmbedBuilder()
            .setColor(color)
            .setTitle(t('title', { type: t(type.label) }))
            .setDescription(lines.join('\n') || t('nobody'))
            .setTimestamp()
        return message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } })
    },
}
