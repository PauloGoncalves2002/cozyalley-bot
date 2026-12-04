const musicCommand = require('../../lib/musicCommand')

const EFFECTS = ['3d', 'bassboost', 'echo', 'karaoke', 'nightcore', 'vaporwave']

module.exports = musicCommand({
    description: `Turns an audio effect on/off (${EFFECTS.join(', ')}, or "off")`,
    usage: '<effect | off>',
    aliases: ['efeito', 'filter'],
    run: ({ message, args, queue }) => {
        const effect = args[0]?.toLowerCase()
        if (effect === 'off') queue.filters.clear()
        else if (!EFFECTS.includes(effect)) return message.reply(`That's not an effect! Effects: ${EFFECTS.join(', ')}`)
        else if (queue.filters.has(effect)) queue.filters.remove(effect)
        else queue.filters.add(effect)

        return message.channel.send(`Current queue filter: ${queue.filters.names.join(', ') || 'Off'}`)
    },
})
