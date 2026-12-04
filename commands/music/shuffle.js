const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Shuffles the queue',
    run: async ({ message, queue }) => {
        await queue.shuffle()
        return message.react('🔀')
    },
})
