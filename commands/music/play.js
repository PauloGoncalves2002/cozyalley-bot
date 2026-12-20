const { isYouTubeRateLimit } = require('../../lib/music')

module.exports = {
    description: 'Plays a song (YouTube link, playlist or search)',
    usage: '<song | link>',
    aliases: ['p', 'toca', 'tocar'],
    slash: { options: [{ type: 'string', name: 'song', description: 'Song name, YouTube link or playlist', required: true }] },
    texts: {
        noVoice: 'You need to be in a voice channel to play music.',
        noSong: 'What should I play?',
        rateLimited: 'YouTube is limiting the bot right now. Try again in a while (up to an hour).',
        failed: "I couldn't play that: {error}",
    },
    run: async ({ client, message, text, t }) => {
        const voiceChannel = message.member.voice.channel
        if (!voiceChannel) return message.reply(t('noVoice'))
        if (!text) return message.reply(t('noSong'))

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
                return message.reply(t('rateLimited'))
            }
            console.error('Play failed:', err)
            return message.reply(t('failed', { error: err.message.slice(0, 1800) }))
        }
    },
}
