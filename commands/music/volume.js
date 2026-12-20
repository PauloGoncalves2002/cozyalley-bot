const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Sets the volume (0 to 100)',
    usage: '<0-100>',
    aliases: ['vol'],
    slash: { options: [{ type: 'integer', name: 'volume', description: 'From 0 to 100', required: true, min: 0, max: 100 }] },
    texts: {
        badVolume: 'Please give a volume from 0 to 100.',
        done: 'Volume set to `{volume}%`.',
    },
    run: ({ message, args, queue, t }) => {
        const volume = Number.parseInt(args[0], 10)
        if (!Number.isInteger(volume) || volume < 0 || volume > 100) return message.reply(t('badVolume'))
        queue.setVolume(volume)
        return message.reply(t('done', { volume }))
    },
})
