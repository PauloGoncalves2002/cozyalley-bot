const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Pauses the music',
    run: async ({ message, queue }) => {
        await queue.pause()
        return message.react('⏸️')
    },
})
