const { EmbedBuilder } = require('discord.js')
const User = require('../../models/user-schema')
const { getMember, getAge, numberWithSpaces, msToTime, memberColor } = require('../../lib/utils')
const { getXp } = require('../../lib/xp')
const xpStore = require('../../lib/xpStore')
const names = require('../../lib/names')

const GENDERS = { m: 'Male', f: 'Female' }
const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : 'unknown')

module.exports = {
    description: 'Shows information about a user',
    usage: '[user]',
    aliases: ['sobre'],
    slash: { options: [{ type: 'user', name: 'user', description: 'Whose information to show (you, if empty)' }] },
    texts: {
        notFound: 'Couldn\'t find a member called "{name}" in the server.',
        bot: "You can't do that with bots...",
        noSurvey: "{member} hasn't completed the welcome survey yet.",
        infoTitle: '{member} - Info',
        statsTitle: '{member} - Stats',
        xpTitle: '{member} - Xp',
        noDescription: 'nothing yet',
        unknown: 'unknown',
    },
    run: async ({ message, args, t }) => {
        const member = getMember(message, args.join(' '))
        if (!member) return message.reply({ content: t('notFound', { name: args.join(' ') }), allowedMentions: { parse: [] } })
        if (member.user.bot) return message.reply(t('bot'))

        const userDb = await User.findOne({ discordId: member.id })
        if (!userDb) return message.reply(t('noSurvey', { member: member.displayName }))

        const [own, xp, invites] = await Promise.all([xpStore.getOwnXp(member.id), getXp(member.id), xpStore.getInvites(member.id)])
        const shown = await names.who(message.client, [invites.inviter, userDb.accFrom]) // people who left: by name
        const stat = (label, key) => `**> ${label}:** ${numberWithSpaces(own.n[key])} (${numberWithSpaces(own.chat[key])} xp)`
        const totalMessages = Object.values(own.n).reduce((total, n) => total + (n || 0), 0)

        const age = getAge(userDb.birthday)
        const info = new EmbedBuilder()
            .setColor(memberColor(member))
            .setTitle(t('infoTitle', { member: member.displayName }))
            .setThumbnail(member.user.displayAvatarURL())
            .addFields(
                { name: 'Gender:', value: GENDERS[userDb.gender] ?? 'unknown', inline: true },
                { name: 'Age:', value: age === undefined ? 'unknown' : `${age} (${date(userDb.birthday)})`, inline: true },
                { name: 'Location:', value: userDb.local || 'unknown', inline: true },
                {
                    name: 'Linktr.ee:',
                    value: userDb.linktree ? `[${userDb.linktree}](https://linktr.ee/${userDb.linktree})` : 'unknown',
                    inline: true,
                },
                { name: 'Member since:', value: date(userDb.firstJoin), inline: true },
                { name: 'Invited by:', value: invites.inviter ? shown.get(invites.inviter) ?? `<@${invites.inviter}>` : '-', inline: true },
                { name: 'About me:', value: (userDb.description || t('noDescription')).slice(0, 1024) },
            )
        if (userDb.accFrom) info.addFields({ name: 'Secondary account of:', value: shown.get(userDb.accFrom) ?? `<@${userDb.accFrom}>` })

        const stats = new EmbedBuilder()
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
                        `**> TOTAL:** ${numberWithSpaces(totalMessages)} (${numberWithSpaces(xp.chatXp)} xp)`,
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
                    name: '​',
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
                {
                    name: 'Time in call:',
                    value: `${msToTime(own.callMs)} (${numberWithSpaces(own.call)} xp)`,
                },
            )

        const n = (x) => numberWithSpaces(x)
        const xpEmbed = new EmbedBuilder()
            .setColor(memberColor(member))
            .setTitle(t('xpTitle', { member: member.displayName }))
            .addFields(
                { name: 'ChatXp:', value: n(xp.chatXp), inline: true },
                { name: 'CallXp:', value: n(xp.callXp), inline: true },
                { name: 'AffiliateXp:', value: n(xp.affiliateXp), inline: true },
                { name: 'AwardsXp:', value: n(xp.awardsXp), inline: true },
                { name: 'WarnsXp:', value: xp.warnsXp ? `-${n(xp.warnsXp)}` : '0', inline: true },
                { name: 'FromOtherAccountsXp:', value: n(xp.otherAccsXp), inline: true },
                { name: 'DailyXp:', value: n(xp.dailyXp), inline: true },
                { name: 'GamesXp:', value: xp.gamesXp < 0 ? `-${n(-xp.gamesXp)}` : n(xp.gamesXp), inline: true },
                { name: 'TOTAL:', value: n(xp.totalXp), inline: true },
            )

        return message.channel.send({ embeds: [info, stats, xpEmbed], allowedMentions: { parse: [] } })
    },
}
