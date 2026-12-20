const { EmbedBuilder } = require('discord.js')
const { channels } = require('../../config')
const { replyTemp } = require('../../lib/utils')

module.exports = {
    description: 'Reports a user to the mods',
    usage: '<@user> <reason>',
    slash: {
        ephemeral: true,
        options: [{ type: 'user', name: 'user', description: 'Who to report', required: true }, { type: 'string', name: 'reason', description: 'What happened', required: true }],
    },
    texts: {
        noUser: 'User not found.',
        bot: "You can't report bots... lmao",
        noReason: 'You need to justify your report.',
        noChannel: "I can't find the reports channel, sorry.",
        post: '**> Member:** {member} ({id})\n**> Reported by:** {by}\n**> Reported in:** {channel}\n**> Reason:** {reason}',
        sent: 'Report sent.',
    },
    run: async ({ message, args, t }) => {
        const channel = message.guild.channels.cache.find((c) => c.name === channels.reportsName)
        if (message.deletable) await message.delete()

        const member = message.mentions.members.first()
        if (!member) return replyTemp(message, t('noUser'))
        if (member.user.bot) return replyTemp(message, t('bot'))
        if (!args[1]) return replyTemp(message, t('noReason'))
        if (!channel) return replyTemp(message, t('noChannel'))

        const embed = new EmbedBuilder()
            .setColor('#ff0000')
            .setTimestamp()
            .setFooter({ text: message.guild.name, iconURL: message.guild.iconURL() ?? undefined })
            .setDescription(t('post', { member, id: member.id, by: message.member, channel: message.channel, reason: args.slice(1).join(' ') }))

        await channel.send({ embeds: [embed] })
        return replyTemp(message, t('sent'))
    },
}
