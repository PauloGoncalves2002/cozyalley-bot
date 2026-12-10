const { categories } = require('../../config')

module.exports = {
    description: 'Sets a name for the call',
    usage: '<name>',
    aliases: ['setname', 'setcallname'],
    run: async ({ message, text }) => {
        const voiceChannel = message.member.voice.channel
        if (!voiceChannel) return message.reply('You need to be on a voice call to use this command.')
        if (voiceChannel.parentId !== categories.calls) return message.reply('This only works in calls created by the bot.')
        if (!text) return message.reply("You need to specify the call's new name.")
        // Discord channel names have at most 100 characters, and the chat's name adds "💬│" and "-call-chat"
        if (text.length > 80) return message.reply('That name is too long (80 characters at most).')

        const callChat = message.guild.channels.cache.find((c) => c.topic === voiceChannel.id)
        await callChat?.setName(`💬│${text}-call-chat`)
        await voiceChannel.setName(`🔊│ ${text}`)

        // The name is the member's text: no @everyone or role pings through it
        return message.channel.send({ content: `${message.member} has set the name of the call to 🔊│ ${text}.`, allowedMentions: { parse: ['users'] } })
    },
}
