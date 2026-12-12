const { EmbedBuilder, Events } = require('discord.js')
const log = require('../../lib/logRoutes')

module.exports = (client) => {
    client.on(Events.VoiceStateUpdate, (oldState, newState) => {
        if (oldState.channelId === newState.channelId) return // mute/deafen etc.

        if (!log.hasChannels('voiceMove')) return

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

        log.post('voiceMove', { embeds: [embed] }, newState.guild)
    })
}
