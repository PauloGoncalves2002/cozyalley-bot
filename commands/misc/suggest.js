const { EmbedBuilder } = require('discord.js')
const { channels } = require('../../config')
const { replyTemp } = require('../../lib/utils')

module.exports = {
    description: 'Gives a suggestion for the server',
    usage: '<suggestion>',
    aliases: ['suggestion', 'sugerir', 'sugestão', 'sugestao'],
    slash: { ephemeral: true, options: [{ type: 'string', name: 'suggestion', description: 'Your suggestion', required: true }] },
    texts: {
        empty: 'Soo... what do you want to suggest?',
        noChannel: "I can't find the suggestions channel, sorry.",
        post: '**> Suggested by:** {member}\n**> What:** {text}',
        sent: 'Suggestion sent.',
    },
    run: async ({ message, text, t }) => {
        const channel = message.guild.channels.cache.find((c) => c.name === channels.reportsName)
        if (message.deletable) await message.delete()

        if (!text) return replyTemp(message, t('empty'))
        if (!channel) return replyTemp(message, t('noChannel'))

        const embed = new EmbedBuilder()
            .setColor('#00ff00')
            .setTimestamp()
            .setFooter({ text: message.guild.name, iconURL: message.guild.iconURL() ?? undefined })
            .setDescription(t('post', { member: message.member, text }))

        await channel.send({ embeds: [embed] })
        return replyTemp(message, t('sent'))
    },
}
