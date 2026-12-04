const musicCommand = require('../../lib/musicCommand')

const MODES = ['Off', 'Repeat song', 'Repeat queue']

module.exports = musicCommand({
    description: 'Sets the repeat mode (0 = off, 1 = song, 2 = queue; empty = next mode)',
    usage: '[0 | 1 | 2]',
    aliases: ['loop', 'repete', 'repetir'],
    run: ({ message, args, queue }) => {
        const requested = args[0] === undefined ? undefined : Number.parseInt(args[0], 10)
        if (requested !== undefined && ![0, 1, 2].includes(requested)) return message.reply('Use 0 (off), 1 (song) or 2 (queue).')
        const mode = queue.setRepeatMode(requested)
        return message.reply(`Repeat mode: \`${MODES[mode]}\``)
    },
})
