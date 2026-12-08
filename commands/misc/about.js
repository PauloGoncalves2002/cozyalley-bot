const { EmbedBuilder } = require('discord.js')
const User = require('../../models/user-schema')
const { getMember, getAge, numberWithSpaces, msToTime, memberColor } = require('../../lib/utils')
const { getOrCreateUserXp, getXp } = require('../../lib/xp')

const GENDERS = { m: 'Male', f: 'Female' }
const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : 'unknown')
const invitedBy = (id) => (/^\d{17,20}$/.test(id ?? '') ? `<@${id}>` : 'unknown') // old entries can hold 'error'

module.exports = {
    description: 'Shows information about a user',
    usage: '[user]',
    aliases: ['sobre'],
    slash: { options: [{ type: 'user', name: 'user', description: 'Whose information to show (you, if empty)' }] },
    run: async ({ message, args }) => {
        const member = getMember(message, args.join(' '))
        if (!member) return message.reply({ content: `Couldn't find a member called "${args.join(' ')}" in the server.`, allowedMentions: { parse: [] } })
        if (member.user.bot) return message.reply("You can't do that with bots...")

        const userDb = await User.findOne({ discordId: member.id })
        if (!userDb) return message.reply(`${member.displayName} hasn't completed the welcome survey yet.`)

        const userXp = await getOrCreateUserXp(member.id)
        const xp = await getXp(member.id)
        const stat = (label, key) =>
            `**> ${label}:** ${numberWithSpaces(userXp[`${key}N`])} (${numberWithSpaces(userXp[`${key}Xp`])} xp)`
        const chatKeys = ['mainChat', 'botChat', 'findAGroup', 'callChat', 'others', 'funny', 'music', 'games', 'tech',
            'promotion', 'interesting', 'anime', 'movies', 'sports', 'money', 'cars', 'politics']
        const totalMessages = chatKeys.reduce((total, key) => total + (userXp[`${key}N`] || 0), 0)

        const age = getAge(userDb.birthday)
        const info = new EmbedBuilder()
            .setColor(memberColor(member))
            .setTitle(`${member.displayName} - Info`)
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
                { name: 'Invited by:', value: invitedBy(userDb.invitedById), inline: true },
                { name: 'About me:', value: (userDb.description || 'nothing yet').slice(0, 1024) },
            )
        if (userDb.accFrom) info.addFields({ name: 'Secondary account of:', value: `<@${userDb.accFrom}>` })

        const stats = new EmbedBuilder()
            .setColor(memberColor(member))
            .setTitle(`${member.displayName} - Stats`)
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
                    value: `${msToTime(userXp.callM || 0)} (${numberWithSpaces(userXp.callXp)} xp)`,
                },
            )

        const n = (x) => numberWithSpaces(x)
        const xpEmbed = new EmbedBuilder()
            .setColor(memberColor(member))
            .setTitle(`${member.displayName} - Xp`)
            .addFields(
                { name: 'ChatXp:', value: n(xp.chatXp), inline: true },
                { name: 'CallXp:', value: n(xp.callXp), inline: true },
                { name: 'AffiliateXp:', value: n(xp.affiliateXp), inline: true },
                { name: 'AwardsXp:', value: n(xp.awardsXp), inline: true },
                { name: 'WarnsXp:', value: xp.warnsXp ? `-${n(xp.warnsXp)}` : '0', inline: true },
                { name: 'FromOtherAccountsXp:', value: n(xp.otherAccsXp), inline: true },
                { name: 'DailyXp:', value: n(xp.dailyXp), inline: true },
                { name: 'TOTAL:', value: n(xp.totalXp), inline: true },
            )

        return message.channel.send({ embeds: [info, stats, xpEmbed], allowedMentions: { parse: [] } })
    },
}
