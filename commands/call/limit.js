const { categories } = require('../../config')

module.exports = {
    description: 'Sets a user limit on the call',
    usage: '<number | auto | remove>',
    aliases: ['setlimit', 'setcalllimit'],
    texts: {
        notInCall: 'You need to be on a voice call to use this command.',
        notDynamic: 'This only works in calls created by the bot.',
        noLimit: 'You need to specify the new user limit.',
        alreadyNoLimit: "{call} already doesn't have a user limit.",
        removed: "{member} removed {call}'s user limit.",
        notOne: "You can't set the limit to 1.",
        auto: "{member} has set {call}'s user limit to auto ({count} users at the time).",
        badNumber: 'Please use a number between 2 and 99.',
        same: "That's already the user limit.",
        set: '{member} has set the user limit of the call to {limit}.',
    },
    run: async ({ message, args, t }) => {
        const voiceChannel = message.member.voice.channel
        if (!voiceChannel) return message.reply(t('notInCall'))
        if (voiceChannel.parentId !== categories.calls) return message.reply(t('notDynamic'))

        const arg = args[0]?.toLowerCase()
        if (!arg) return message.reply(t('noLimit'))

        if (arg === '0' || arg === 'remove') {
            if (voiceChannel.userLimit === 0) return message.reply(t('alreadyNoLimit', { call: voiceChannel }))
            await voiceChannel.setUserLimit(0)
            return message.channel.send(t('removed', { member: message.member, call: voiceChannel }))
        }

        if (arg === 'auto' || arg === 'automatic') {
            const size = voiceChannel.members.size
            if (size === 1) return message.reply(t('notOne'))
            await voiceChannel.setUserLimit(size)
            return message.channel.send(t('auto', { member: message.member, call: voiceChannel, count: size }))
        }

        const limit = Number.parseInt(arg, 10)
        if (!Number.isInteger(limit) || limit < 0 || limit > 99) return message.reply(t('badNumber'))
        if (limit === 1) return message.reply(t('notOne'))
        if (limit === voiceChannel.userLimit) return message.reply(t('same'))

        await voiceChannel.setUserLimit(limit)
        return message.channel.send(t('set', { member: message.member, limit }))
    },
}
