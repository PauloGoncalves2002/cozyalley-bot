const { EmbedBuilder } = require('discord.js')
const { channels } = require('../../config')
const { replyTemp } = require('../../lib/utils')

module.exports = {
    description: 'Gives a suggestion for the server',
    usage: '<suggestion>',
    aliases: ['suggestion', 'sugerir', 'sugestão', 'sugestao'],
    slash: { ephemeral: true, options: [{ type: 'string', name: 'suggestion', description: 'Your suggestion', required: true }] },
    run: async ({ message, text }) => {
        const channel = message.guild.channels.cache.find((c) => c.name === channels.reportsName)
        if (message.deletable) await message.delete()

        if (!text) return replyTemp(message, 'Soo... what do you want to suggest?')
        if (!channel) return replyTemp(message, "I can't find the suggestions channel, sorry.")

        const embed = new EmbedBuilder()
            .setColor('#00ff00')
            .setTimestamp()
            .setFooter({ text: message.guild.name, iconURL: message.guild.iconURL() ?? undefined })
            .setDescription(`**> Suggested by:** ${message.member}\n**> What:** ${text}`)

        await channel.send({ embeds: [embed] })
        return replyTemp(message, 'Suggestion sent.')
    },
}
