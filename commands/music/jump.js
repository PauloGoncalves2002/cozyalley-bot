const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Jumps to a song in the queue',
    usage: '<position>',
    texts: {
        badPosition: 'Please give a position between 2 and {max}.',
        jumped: 'Jumped to `{song}`.',
    },
    run: async ({ message, args, queue, t }) => {
        const position = Number.parseInt(args[0], 10)
        if (!Number.isInteger(position) || position < 2 || position > queue.songs.length) {
            return message.reply(t('badPosition', { max: queue.songs.length }))
        }
        const song = await queue.jump(position - 1)
        return message.reply(t('jumped', { song: song.name }))
    },
})
