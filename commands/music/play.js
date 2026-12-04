module.exports = {
    description: 'Plays a song (YouTube link, playlist or search)',
    usage: '<song | link>',
    aliases: ['p', 'toca', 'tocar'],
    run: async ({ client, message, text }) => {
        const voiceChannel = message.member.voice.channel
        if (!voiceChannel) return message.reply('You need to be in a voice channel to play music.')
        if (!text) return message.reply('What should I play?')

        try {
            await client.distube.play(voiceChannel, text, { member: message.member, textChannel: message.channel, message })
        } catch (err) {
            console.error('Play failed:', err)
            return message.reply(`I couldn't play that: ${err.message.slice(0, 1800)}`)
        }
    },
}
