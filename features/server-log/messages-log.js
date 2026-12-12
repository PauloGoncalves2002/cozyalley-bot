const { EmbedBuilder, Events } = require('discord.js')
const log = require('../../lib/logRoutes')

module.exports = (client) => {
    client.on(Events.MessageCreate, (message) => {
        if (message.author.bot || !message.guild || !message.content) return

        if (!log.hasChannels('messageSent')) return

        const embed = new EmbedBuilder()
            .addFields(
                { name: 'From:', value: `${message.author} (${message.author.id})` },
                { name: 'Where:', value: `${message.channel}` },
                { name: 'What:', value: message.content.slice(0, 1024) },
            )
            .setTimestamp(message.createdAt)

        log.post('messageSent', { embeds: [embed] }, message.guild)
    })
}
