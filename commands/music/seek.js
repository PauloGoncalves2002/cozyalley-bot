const musicCommand = require('../../lib/musicCommand')

module.exports = musicCommand({
    description: 'Goes to a time in the current song (in seconds)',
    usage: '<seconds>',
    texts: {
        notANumber: '"{value}" is not a valid number!',
        tooLong: 'The song does not have {seconds} seconds!',
        done: 'Skipped to {seconds} seconds!',
    },
    run: async ({ message, args, queue, t }) => {
        const seconds = Number(args[0])
        if (!args[0] || Number.isNaN(seconds) || seconds < 0) return message.reply(t('notANumber', { value: args[0] ?? '' }))
        if (seconds > queue.songs[0].duration) return message.reply(t('tooLong', { seconds }))

        await queue.seek(seconds)
        return message.channel.send(t('done', { seconds }))
    },
})
