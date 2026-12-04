const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Resumes the music',
    run: async ({ message, queue }) => {
        await queue.resume()
        return message.react('▶️')
    },
})
