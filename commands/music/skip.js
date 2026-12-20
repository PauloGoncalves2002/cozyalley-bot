const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Skips the current song',
    aliases: ['s', 'pula', 'pular'],
    texts: { lastSong: 'That was the last song, stopping.' },
    run: async ({ message, queue, t }) => {
        if (queue.songs.length <= 1) {
            await queue.stop()
            return message.reply(t('lastSong'))
        }
        await queue.skip()
        return message.react('⏭️')
    },
})
