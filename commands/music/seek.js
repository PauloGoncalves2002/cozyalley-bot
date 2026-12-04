const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Goes to a time in the current song (in seconds)',
    usage: '<seconds>',
    run: async ({ message, args, queue }) => {
        const seconds = Number(args[0])
        if (!args[0] || Number.isNaN(seconds) || seconds < 0) return message.reply(`"${args[0] ?? ''}" is not a valid number!`)
        if (seconds > queue.songs[0].duration) return message.reply(`The song does not have ${seconds} seconds!`)

        await queue.seek(seconds)
        return message.channel.send(`Skipped to ${seconds} seconds!`)
    },
})
