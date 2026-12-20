const { categories } = require('../../config')

module.exports = {
    description: 'Sets a name for the call',
    usage: '<name>',
    aliases: ['setname', 'setcallname'],
    texts: {
        notInCall: 'You need to be on a voice call to use this command.',
        notDynamic: 'This only works in calls created by the bot.',
        noName: "You need to specify the call's new name.",
        tooLong: 'That name is too long (80 characters at most).',
        done: '{member} has set the name of the call to 🔊│ {name}.',
    },
    run: async ({ message, text, t }) => {
        const voiceChannel = message.member.voice.channel
        if (!voiceChannel) return message.reply(t('notInCall'))
        if (voiceChannel.parentId !== categories.calls) return message.reply(t('notDynamic'))
        if (!text) return message.reply(t('noName'))
        // Discord channel names have at most 100 characters, and the chat's name adds "💬│" and "-call-chat"
        if (text.length > 80) return message.reply(t('tooLong'))

        const callChat = message.guild.channels.cache.find((c) => c.topic === voiceChannel.id)
        await callChat?.setName(`💬│${text}-call-chat`)
        await voiceChannel.setName(`🔊│ ${text}`)

        // The name is the member's text: no @everyone or role pings through it
        return message.channel.send({ content: t('done', { member: message.member, name: text }), allowedMentions: { parse: ['users'] } })
    },
}
