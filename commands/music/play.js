const { isYouTubeRateLimit } = require('../../lib/music')

module.exports = {
    description: 'Plays a song (YouTube link, playlist or search)',
    usage: '<song | link>',
    aliases: ['p', 'toca', 'tocar'],
    slash: { options: [{ type: 'string', name: 'song', description: 'Song name, YouTube link or playlist', required: true }] },
    run: async ({ client, message, text }) => {
        const voiceChannel = message.member.voice.channel
        if (!voiceChannel) return message.reply('You need to be in a voice channel to play music.')
        if (!text) return message.reply('What should I play?')

        try {
            await client.distube.play(voiceChannel, text, {
                member: message.member,
                textChannel: message.channel,
                message: message.isInteraction ? undefined : message,
            })
        } catch (err) {
            if (isYouTubeRateLimit(err)) {
                // YouTube blocks the server's IP for a while; not a bug, so not reported as an error
                console.error(`Play: YouTube is rate-limiting the bot (${message.author.tag}: ${text.slice(0, 100)})`)
                return message.reply('YouTube is limiting the bot right now. Try again in a while (up to an hour).')
            }
            console.error('Play failed:', err)
            return message.reply(`I couldn't play that: ${err.message.slice(0, 1800)}`)
        }
    },
}
