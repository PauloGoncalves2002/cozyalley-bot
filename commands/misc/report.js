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
    run: async ({ message, args }) => {
        const channel = message.guild.channels.cache.find((c) => c.name === channels.reportsName)
        if (message.deletable) await message.delete()

        const member = message.mentions.members.first()
        if (!member) return replyTemp(message, 'User not found.')
        if (member.user.bot) return replyTemp(message, "You can't report bots... lmao")
        if (!args[1]) return replyTemp(message, 'You need to justify your report.')
        if (!channel) return replyTemp(message, "I can't find the reports channel, sorry.")

        const embed = new EmbedBuilder()
            .setColor('#ff0000')
            .setTimestamp()
            .setFooter({ text: message.guild.name, iconURL: message.guild.iconURL() ?? undefined })
            .setDescription(
                [
                    `**> Member:** ${member} (${member.id})`,
                    `**> Reported by:** ${message.member}`,
                    `**> Reported in:** ${message.channel}`,
                    `**> Reason:** ${args.slice(1).join(' ')}`,
                ].join('\n'),
            )

        await channel.send({ embeds: [embed] })
        return replyTemp(message, 'Report sent.')
    },
}
