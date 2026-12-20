const musicCommand = require('../../lib/musicCommand')

const MODES = ['modeOff', 'modeSong', 'modeQueue']

module.exports = musicCommand({
    description: 'Sets the repeat mode (0 = off, 1 = song, 2 = queue; empty = next mode)',
    usage: '[0 | 1 | 2]',
    aliases: ['loop', 'repete', 'repetir'],
    texts: {
        badMode: 'Use 0 (off), 1 (song) or 2 (queue).',
        mode: 'Repeat mode: `{mode}`',
        modeOff: 'Off',
        modeSong: 'Repeat song',
        modeQueue: 'Repeat queue',
    },
    run: ({ message, args, queue, t }) => {
        const requested = args[0] === undefined ? undefined : Number.parseInt(args[0], 10)
        if (requested !== undefined && ![0, 1, 2].includes(requested)) return message.reply(t('badMode'))
        const mode = queue.setRepeatMode(requested)
        return message.reply(t('mode', { mode: t(MODES[mode]) }))
    },
})
