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
const { textsFor } = require('../../lib/commandTexts')

const TEXTS = {
    notFound: 'Couldn\'t find a member called "{name}" in the server.',
    bot: "You can't do that with bots...",
    noSurvey: "{member} hasn't completed the welcome survey yet.",
    secondary: '{member} is a secondary account: its XP counts for {main}, which has the rank.',
    title: '{member} - {rank}',
    footer: 'Ranks are updated once a day',
    streakTitle: 'Rank streak',
    streakDay: '{count} day without dropping a rank',
    streakDays: '{count} days without dropping a rank',
    streakLow: '🔥 {days}. From {rank} up, each day adds XP.',
    streak: '🔥 {days}: **+{boost} XP** in chats and calls{limit}. Dropping a rank starts it again.',
    streakMax: ' (the most)',
    streakUpTo: ' (up to +{max})',
    keep: 'To keep {rank}:',
    next: 'Next rank: {rank}',
    highest: 'Highest rank! 💎',
}
const t = textsFor('rank', TEXTS)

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
    const days = t(rs === 1 ? 'streakDay' : 'streakDays', { count: rs })
    if (rk < s.fromRank) return t('streakLow', { days, rank: rankRequirements[s.fromRank - 1]?.name ?? `rank ${s.fromRank}` })
    const boost = rankStreakBoost(rk, rs)
    const pct = (x) => `${Math.round((x - 1) * 1000) / 10}%`
    return t('streak', { days, boost: pct(boost), limit: boost >= s.max ? t('streakMax') : t('streakUpTo', { max: pct(s.max) }) })
}

module.exports = {
    description: "Shows a user's rank and what they need for the next one",
    usage: '[user]',
    aliases: ['ranks', 'nivel'],
    slash: { options: [{ type: 'user', name: 'user', description: 'Whose rank to show (you, if empty)' }] },
    texts: TEXTS,
    run: async ({ message, args }) => {
        const member = getMember(message, args.join(' '))
        if (!member) return message.reply({ content: t('notFound', { name: args.join(' ') }), allowedMentions: { parse: [] } })
        if (member.user.bot) return message.reply(t('bot'))

        const userDb = await User.findOne({ discordId: member.id })
        if (!userDb?.rank) return message.reply(t('noSurvey', { member: member.displayName }))
        if (userDb.accFrom) {
            return message.reply({
                content: t('secondary', { member: member.displayName, main: await names.whoOne(message.client, userDb.accFrom) }),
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
            .setTitle(t('title', { member: member.displayName, rank: rankRequirements[rank - 1].name }))
            .setThumbnail(member.user.displayAvatarURL())
            .setFooter({ text: t('footer') })

        const streak = streakLine(userDb)
        if (streak) embed.addFields({ name: t('streakTitle'), value: streak })
        if (rank > 1) embed.addFields({ name: t('keep', { rank: rankRequirements[rank - 1].name }), value: list(keepChecks(checkRequirements(rank - 1, xp, history, today))) })
        if (rank < rankRequirements.length) {
            embed.addFields({ name: t('next', { rank: rankRequirements[rank].name }), value: list(checkRequirements(rank, xp, history, today)) })
        } else {
            embed.setDescription(t('highest'))
        }
        return message.channel.send({ embeds: [embed] })
    },
}
