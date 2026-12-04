const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Jumps to a song in the queue',
    usage: '<position>',
    run: async ({ message, args, queue }) => {
        const position = Number.parseInt(args[0], 10)
        if (!Number.isInteger(position) || position < 2 || position > queue.songs.length) {
            return message.reply(`Please give a position between 2 and ${queue.songs.length}.`)
        }
        const song = await queue.jump(position - 1)
        return message.reply(`Jumped to \`${song.name}\`.`)
    },
})
