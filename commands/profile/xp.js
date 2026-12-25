const { EmbedBuilder, PermissionFlagsBits } = require('discord.js')
const User = require('../../models/user-schema')
const Award = require('../../models/award-schema')
const Warn = require('../../models/warn-schema')
const { getMember, numberWithSpaces: n, msToTime, memberColor } = require('../../lib/utils')
const { getXp } = require('../../lib/xp')
const xpStore = require('../../lib/xpStore')
const { SERVER_OWNER_ID } = require('../../lib/xpRules')
const names = require('../../lib/names')

const date = (d) => (d ? `<t:${Math.floor(new Date(d).getTime() / 1000)}:d>` : '?')
const records = (list, sign) =>
    list.map((r) => `${sign}${n(r.xp)} ${date(r.timestamp)} - ${(r.reason ?? '').slice(0, 80)}`).join('\n').slice(0, 1024) || 'none'
// people who left show by name: their mention would read "@unknown-user" (lib/names.js)
const list = (ids, shown) => ids.map((id) => shown.get(id) ?? `<@${id}>`).join(', ').slice(0, 1024) || 'none'

const signed = (xp) => (xp < 0 ? `-${n(-xp)}` : n(xp))

// !xp: where a member's XP comes from, for everyone. Admins also see the awards, warns, invites
// and secondary accounts behind it.
module.exports = {
    description: 'Shows where the XP comes from: messages in each chat, calls, daily, games, invites...',
    usage: '[user]',
    slash: { options: [{ type: 'user', name: 'user', description: 'Whose XP to show (yours, if empty)' }] },
    texts: {
        notFound: 'Couldn\'t find a member called "{name}" in the server.',
        bot: "You can't do that with bots...",
        noSurvey: "{member} hasn't completed the welcome survey yet.",
        title: '{member} - XP',
        statsTitle: '{member} - Messages and calls',
    },
    run: async ({ message, args, t }) => {
        const member = getMember(message, args.join(' '))
        if (!member) return message.reply({ content: t('notFound', { name: args.join(' ') }), allowedMentions: { parse: [] } })
        if (member.user.bot) return message.reply(t('bot'))

        const admin = message.member.permissions.has(PermissionFlagsBits.Administrator)
        const userDb = await User.findOne({ discordId: member.id }).lean()
        if (!userDb && !admin) return message.reply(t('noSurvey', { member: member.displayName }))

        const [own, xp] = await Promise.all([xpStore.getOwnXp(member.id), getXp(member.id)])
        const embeds = [xpEmbed(member, xp, t), statsEmbed(member, own, xp, t)]
        if (admin) embeds.push(await adminEmbed(message, member, userDb))
        return message.channel.send({ embeds, allowedMentions: { parse: [] } })
    },
}

function xpEmbed(member, xp, t) {
    return new EmbedBuilder()
        .setColor(memberColor(member))
        .setTitle(t('title', { member: member.displayName }))
        .setThumbnail(member.user.displayAvatarURL())
        .addFields(
            { name: 'Total:', value: n(xp.totalXp), inline: true },
            { name: 'Chat:', value: n(xp.chatXp), inline: true },
            { name: 'Call:', value: n(xp.callXp), inline: true },
            { name: 'Daily:', value: n(xp.dailyXp), inline: true },
            { name: 'Games:', value: signed(xp.gamesXp), inline: true },
            { name: 'Awards:', value: n(xp.awardsXp), inline: true },
            { name: 'Warns:', value: xp.warnsXp ? `-${n(xp.warnsXp)}` : '0', inline: true },
            { name: 'Affiliate:', value: n(xp.affiliateXp), inline: true },
            { name: 'From other accounts:', value: n(xp.otherAccsXp), inline: true },
        )
}

function statsEmbed(member, own, xp, t) {
    const stat = (label, key) => `**> ${label}:** ${n(own.n[key])} (${n(own.chat[key])} xp)`
    const totalMessages = Object.values(own.n).reduce((total, count) => total + (count || 0), 0)
    return new EmbedBuilder()
        .setColor(memberColor(member))
        .setTitle(t('statsTitle', { member: member.displayName }))
        .addFields(
            {
                name: 'Main chats:',
                value: [
                    stat('Casual-chat', 'mainChat'),
                    stat('Bots-chat', 'botChat'),
                    stat('Find-a-group', 'findAGroup'),
                    stat('Call-chat', 'callChat'),
                    stat('Others', 'others'),
                    `**> TOTAL:** ${n(totalMessages)} (${n(xp.chatXp)} xp)`,
                ].join('\n'),
                inline: true,
            },
            {
                name: 'Thematic chats:',
                value: [
                    stat('Funny', 'funny'),
                    stat('Music', 'music'),
                    stat('Games', 'games'),
                    stat('Technology', 'tech'),
                    stat('Self-promotion', 'promotion'),
                    stat('Interesting-stuff', 'interesting'),
                ].join('\n'),
                inline: true,
            },
            {
                name: '\u200b',
                value: [
                    stat('Anime-and-japan', 'anime'),
                    stat('Movies-and-series', 'movies'),
                    stat('Sports-and-esports', 'sports'),
                    stat('Finance-and-trading', 'money'),
                    stat('Cars-and-motorsport', 'cars'),
                    stat('Politics-and-philosophy', 'politics'),
                ].join('\n'),
                inline: true,
            },
            { name: 'Time in call:', value: `${msToTime(own.callMs)} (${n(own.call)} xp)` },
        )
}

/** What only admins see: the records behind the XP. */
async function adminEmbed(message, member, userDb) {
    const [awards, warns, invites, inDb, alts] = await Promise.all([
        Award.find({ discordId: member.id }).sort({ timestamp: -1 }).limit(10).lean(),
        Warn.find({ discordId: member.id }).sort({ timestamp: -1 }).limit(10).lean(),
        xpStore.getInvites(member.id),
        User.countDocuments({ invitedById: member.id }),
        User.find({ accFrom: member.id }, { discordId: 1 }).lean(),
    ])
    const shown = await names.who(message.client, [invites.inviter, userDb?.accFrom, ...invites.invited, ...alts.map((u) => u.discordId)])
    const recorded = invites.inviter === SERVER_OWNER_ID && userDb?.invitedById !== SERVER_OWNER_ID ? ' (none recorded)' : ''
    return new EmbedBuilder()
        .setColor(memberColor(member))
        .setTitle(`${member.displayName} - Admin details`)
        .setDescription(userDb ? null : "⚠️ Not in the database (hasn't started the welcome survey).")
        .addFields(
            { name: 'Rank:', value: String(userDb?.rank ?? '-'), inline: true },
            { name: 'Invited by:', value: invites.inviter ? `${shown.get(invites.inviter)}${recorded}` : '-', inline: true },
            { name: 'Secondary account of:', value: userDb?.accFrom ? shown.get(userDb.accFrom) ?? `<@${userDb.accFrom}>` : '-', inline: true },
            { name: `Invited (${invites.invited.length} count, ${inDb} recorded):`, value: list(invites.invited, shown) },
            { name: `Secondary accounts (${alts.length}):`, value: list(alts.map((u) => u.discordId), shown) },
            { name: 'Last awards:', value: records(awards, '+') },
            { name: 'Last warns:', value: records(warns, '-') },
        )
}
