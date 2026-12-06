const { categories } = require('../../config')

module.exports = {
    description: 'Sets a user limit on the call',
    usage: '<number | auto | remove>',
    aliases: ['setlimit', 'setcalllimit'],
    run: async ({ message, args }) => {
        const voiceChannel = message.member.voice.channel
        if (!voiceChannel) return message.reply('You need to be on a voice call to use this command.')
        if (voiceChannel.parentId !== categories.calls) return message.reply('This only works in calls created by the bot.')

        const arg = args[0]?.toLowerCase()
        if (!arg) return message.reply('You need to specify the new user limit.')

        if (arg === '0' || arg === 'remove') {
            if (voiceChannel.userLimit === 0) return message.reply(`${voiceChannel} already doesn't have a user limit.`)
            await voiceChannel.setUserLimit(0)
            return message.channel.send(`${message.member} removed ${voiceChannel}'s user limit.`)
        }

        if (arg === 'auto' || arg === 'automatic') {
            const size = voiceChannel.members.size
            if (size === 1) return message.reply("You can't set the limit to 1.")
            await voiceChannel.setUserLimit(size)
            return message.channel.send(`${message.member} has set ${voiceChannel}'s user limit to auto (${size} users at the time).`)
        }

        const limit = Number.parseInt(arg, 10)
        if (!Number.isInteger(limit) || limit < 0 || limit > 99) return message.reply('Please use a number between 2 and 99.')
        if (limit === 1) return message.reply("You can't set the limit to 1.")
        if (limit === voiceChannel.userLimit) return message.reply("That's already the user limit.")

        await voiceChannel.setUserLimit(limit)
        return message.channel.send(`${message.member} has set the user limit of the call to ${limit}.`)
    },
}
