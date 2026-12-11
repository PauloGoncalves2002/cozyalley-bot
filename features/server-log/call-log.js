const { EmbedBuilder, Events } = require('discord.js')
const { channels, logging } = require('../../config')

module.exports = (client) => {
    client.on(Events.VoiceStateUpdate, (oldState, newState) => {
        if (oldState.channelId === newState.channelId) return // mute/deafen etc.

        const logChannel = newState.guild.channels.cache.get(channels.callLog)
        if (!logChannel || !logging.channelCalls) return

        const embed = new EmbedBuilder()
            .addFields({ name: 'Who:', value: `${newState.member} (${newState.id})` })
            .setTimestamp()

        if (!oldState.channel) {
            embed.addFields({ name: 'Where:', value: newState.channel.name }, { name: 'What:', value: 'Joined the channel' })
        } else if (!newState.channel) {
            embed.addFields({ name: 'Where:', value: oldState.channel.name }, { name: 'What:', value: 'Left the channel' })
        } else {
            embed.addFields(
                { name: 'Where (old):', value: oldState.channel.name },
                { name: 'Where (new):', value: newState.channel.name },
                { name: 'What:', value: 'Changed channel' },
            )
        }

        logChannel.send({ embeds: [embed] }).catch((err) => console.error('call-log:', err.message))
    })
}
