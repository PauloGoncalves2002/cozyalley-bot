const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Skips the current song',
    aliases: ['s', 'pula', 'pular'],
    run: async ({ message, queue }) => {
        if (queue.songs.length <= 1) {
            await queue.stop()
            return message.reply('That was the last song, stopping.')
        }
        await queue.skip()
        return message.react('⏭️')
    },
})
