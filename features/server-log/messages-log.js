const { EmbedBuilder, Events } = require('discord.js')
const { channels, logging } = require('../../config')

module.exports = (client) => {
    client.on(Events.MessageCreate, (message) => {
        if (message.author.bot || !message.guild || !message.content) return

        const logChannel = message.guild.channels.cache.get(channels.messagesLog)
        if (!logChannel || !logging.channelMessages) return

        const embed = new EmbedBuilder()
            .addFields(
                { name: 'From:', value: `${message.author} (${message.author.id})` },
                { name: 'Where:', value: `${message.channel}` },
                { name: 'What:', value: message.content.slice(0, 1024) },
            )
            .setTimestamp(message.createdAt)

        logChannel.send({ embeds: [embed] }).catch((err) => console.error('messages-log:', err.message))
    })
}
