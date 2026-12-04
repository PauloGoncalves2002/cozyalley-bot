const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Stops the music and clears the queue',
    run: async ({ message, queue }) => {
        await queue.stop()
        return message.react('⏹️')
    },
})
